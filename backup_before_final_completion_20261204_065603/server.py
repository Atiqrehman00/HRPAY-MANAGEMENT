import json, os, sqlite3, secrets, hmac, hashlib
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from datetime import datetime, date
from urllib.parse import urlparse, parse_qs
import re

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "hrpayroll.sqlite3"
ENV = ROOT / "backend" / ".env"

def load_env():
    result = {}
    if ENV.exists():
        for line in ENV.read_text().splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                result[k.strip()] = v.strip()
    return result

CONFIG = load_env()

def connect():
    db = sqlite3.connect(DB, timeout=20)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def initialize():
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS employees (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            department TEXT,
            designation TEXT,
            salary REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'Active',
            data_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id TEXT NOT NULL,
            work_date TEXT NOT NULL,
            check_in TEXT,
            check_out TEXT,
            status TEXT,
            data_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(employee_id, work_date),
            FOREIGN KEY(employee_id) REFERENCES employees(id)
        );

        CREATE TABLE IF NOT EXISTS leaves (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id TEXT NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            data_json TEXT NOT NULL,
            FOREIGN KEY(employee_id) REFERENCES employees(id)
        );

        CREATE TABLE IF NOT EXISTS payroll (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id TEXT NOT NULL,
            payroll_month TEXT NOT NULL,
            data_json TEXT NOT NULL,
            UNIQUE(employee_id, payroll_month)
        );

        CREATE TABLE IF NOT EXISTS integration_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source TEXT NOT NULL,
            event_type TEXT NOT NULL,
            payload TEXT NOT NULL,
            result TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action TEXT NOT NULL,
            details TEXT,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS system_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """)

def now():
    return datetime.now().astimezone().isoformat()

def save_event(db, source, event_type, payload, result):
    db.execute(
        "INSERT INTO integration_events(source,event_type,payload,result,created_at) VALUES(?,?,?,?,?)",
        (source, event_type, json.dumps(payload), result, now())
    )

def audit(db, action, details=""):
    db.execute(
        "INSERT INTO audit_logs(action,details,created_at) VALUES(?,?,?)",
        (action, details, now())
    )


def calculate_payroll(snapshot, payroll_month):
    datetime.strptime(payroll_month, "%Y-%m")
    start = date.fromisoformat(payroll_month + "-01")
    if start.month == 12:
        next_month = date(start.year + 1, 1, 1)
    else:
        next_month = date(start.year, start.month + 1, 1)
    end = date.fromordinal(next_month.toordinal() - 1)
    today_date = date.today()
    cutoff = min(end, today_date) if payroll_month == today_date.strftime("%Y-%m") else end
    future = payroll_month > today_date.strftime("%Y-%m")
    settings = snapshot.get("settings", {})
    working_days = set(snapshot.get("workingDays", [1,2,3,4,5,6]))
    working_days_per_month = max(1, int(settings.get("workingDays", 26) or 26))
    attendance_map = {(a.get("id"), a.get("date")): a for a in snapshot.get("attendance", []) if isinstance(a, dict)}
    leaves = snapshot.get("leaves", [])
    adjustments = snapshot.get("adjustments", {})
    shifts = {s.get("id"): s for s in snapshot.get("shifts", []) if isinstance(s, dict)}
    output = []
    for emp in snapshot.get("employees", []):
        if not isinstance(emp, dict) or emp.get("status", "Active") != "Active":
            continue
        employee_id = emp.get("id")
        shift = shifts.get(emp.get("shift"), {})
        shift_start = shift.get("start", "09:00")
        grace = int(shift.get("grace", settings.get("grace", 15)) or 0)
        very_late = settings.get("very", "09:31")
        critical = settings.get("critical", "10:01")
        try:
            start_minutes = int(shift_start[:2]) * 60 + int(shift_start[3:5])
            very_minutes = int(very_late[:2]) * 60 + int(very_late[3:5])
            critical_minutes = int(critical[:2]) * 60 + int(critical[3:5])
        except Exception:
            start_minutes, very_minutes, critical_minutes = 540, 571, 601
        absent = late = scheduled = 0
        cursor = start
        if not future:
            while cursor <= cutoff:
                ds = cursor.isoformat()
                if cursor.weekday() + 1 in working_days and (not emp.get("joining") or ds >= emp.get("joining")):
                    scheduled += 1
                    record = attendance_map.get((employee_id, ds))
                    if record and record.get("in"):
                        raw_time = record.get("in")
                        try:
                            hh, mm = [int(x) for x in raw_time.split(":")[:2]]
                            arrival = hh * 60 + mm
                            if arrival > start_minutes + grace:
                                late += 1
                        except Exception:
                            pass
                    else:
                        paid_leave = any(l.get("id") == employee_id and l.get("status") == "Approved" and l.get("type") != "Unpaid" and l.get("start", "9999") <= ds <= l.get("end", "0000") for l in leaves)
                        if not paid_leave:
                            absent += 1
                cursor = date.fromordinal(cursor.toordinal() + 1)
        adj = adjustments.get(employee_id + "_" + payroll_month, {})
        base = max(0.0, float(emp.get("salary", 0) or 0))
        late_deduction_days = (late // 3) * 0.5
        deduction_days = absent + late_deduction_days
        absence_deduction = min(base, base / working_days_per_month * deduction_days)
        advance = float(adj.get("advance", 0) or 0)
        other = float(adj.get("other", 0) or 0)
        tax = float(adj.get("tax", 0) or 0)
        deduction = min(base, absence_deduction + advance + other + tax)
        bonus = float(adj.get("bonus", 0) or 0)
        overtime = float(adj.get("overtime", 0) or 0) * float(adj.get("rate", 0) or 0)
        output.append({"employee_id": employee_id, "employee_name": emp.get("name", ""), "month": payroll_month, "basic_salary": round(base, 2), "scheduled_days": scheduled, "absent_days": absent, "late_count": late, "late_deduction_days": late_deduction_days, "deduction": round(deduction, 2), "bonus": round(bonus, 2), "overtime": round(overtime, 2), "net_salary": round(max(0, base + bonus + overtime - deduction), 2)})
    return {"month": payroll_month, "employees": output, "total_net_payroll": round(sum(x["net_salary"] for x in output), 2), "total_deductions": round(sum(x["deduction"] for x in output), 2)}

class Handler(BaseHTTPRequestHandler):
    server_version = "HRPAY/3.0"

    def send_json(self, status, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        origin = self.headers.get("Origin", "")
        allowed = {
            "http://localhost:8158",
            "http://127.0.0.1:8158",
            "http://localhost:8160",
            "http://127.0.0.1:8160"
        }
        if origin in allowed:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Credentials", "true")
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self):
        size = int(self.headers.get("Content-Length", "0"))
        if size > 1_000_000:
            raise ValueError("Request too large")
        return json.loads(self.rfile.read(size) or b"{}")

    def authorized(self):
        expected = CONFIG.get("HR_ADMIN_TOKEN", "")
        supplied = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        return bool(expected) and hmac.compare_digest(expected, supplied)

    def do_OPTIONS(self):
        origin = self.headers.get("Origin", "")
        allowed = {
            "http://localhost:8158",
            "http://127.0.0.1:8158",
            "http://localhost:8160",
            "http://127.0.0.1:8160"
        }
        self.send_response(204)
        if origin in allowed:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Credentials", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Webhook-Secret")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path

        if path == "/api/health":
            return self.send_json(200, {
                "status": "ok",
                "service": "HRPAY Backend",
                "database": DB.exists(),
                "zapier_secret_configured": bool(CONFIG.get("ZAPIER_WEBHOOK_SECRET")),
                "zapier_catch_hook_configured": bool(CONFIG.get("ZAPIER_CATCH_HOOK_URL")),
                "timestamp": now()
            })

        if path == "/api/v1/zapier/payroll":
            secret = CONFIG.get("ZAPIER_WEBHOOK_SECRET", "")
            supplied = self.headers.get("X-Webhook-Secret", "")
            if not secret or not hmac.compare_digest(secret, supplied):
                return self.send_json(401, {"error": "Invalid webhook secret"})
            try:
                body = self.read_json()
                month = str(body.get("month") or date.today().strftime("%Y-%m"))
                with connect() as db:
                    row = db.execute("SELECT value FROM system_settings WHERE key='frontend_snapshot'").fetchone()
                    snapshot = json.loads(row["value"]) if row else {}
                result = calculate_payroll(snapshot, month)
                with connect() as db:
                    for item in result["employees"]:
                        db.execute("""INSERT INTO payroll(employee_id,payroll_month,data_json) VALUES(?,?,?)
                            ON CONFLICT(employee_id,payroll_month) DO UPDATE SET data_json=excluded.data_json""",
                            (item["employee_id"], month, json.dumps(item, ensure_ascii=False)))
                    save_event(db, "zapier", "monthly_payroll_calculated", body, "success")
                    audit(db, "Monthly payroll calculated", month)
                return self.send_json(200, result)
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path.startswith("/api/") and not self.authorized():
            return self.send_json(401, {"error": "Authentication required"})

        if path == "/api/v1/snapshot":
            with connect() as db:
                row = db.execute(
                    "SELECT value FROM system_settings WHERE key='frontend_snapshot'"
                ).fetchone()
                if not row:
                    return self.send_json(200, {"snapshot": None})
                try:
                    return self.send_json(200, {"snapshot": json.loads(row["value"])})
                except json.JSONDecodeError:
                    return self.send_json(500, {"error": "Stored snapshot is invalid"})

        if path == "/api/v1/employees":
            with connect() as db:
                rows = db.execute("SELECT data_json FROM employees ORDER BY id").fetchall()
                return self.send_json(200, [json.loads(r["data_json"]) for r in rows])

        match = re.fullmatch(r"/api/v1/employees/([A-Za-z0-9_-]+)", path)
        if match:
            employee_id = match.group(1)
            with connect() as db:
                row = db.execute("SELECT data_json FROM employees WHERE id=?", (employee_id,)).fetchone()
                if not row:
                    return self.send_json(404, {"error": "Employee not found"})
                employee_data = json.loads(row["data_json"])
                attendance_rows = db.execute("SELECT data_json FROM attendance WHERE employee_id=? ORDER BY work_date DESC", (employee_id,)).fetchall()
                leave_rows = db.execute("SELECT data_json FROM leaves WHERE employee_id=? ORDER BY start_date DESC", (employee_id,)).fetchall()
                return self.send_json(200, {"employee": employee_data, "attendance": [json.loads(r["data_json"]) for r in attendance_rows], "leaves": [json.loads(r["data_json"]) for r in leave_rows]})

        if path == "/api/v1/attendance":
            employee_id = parse_qs(urlparse(self.path).query).get("employee_id", [None])[0]
            with connect() as db:
                if employee_id:
                    rows = db.execute("SELECT data_json FROM attendance WHERE employee_id=? ORDER BY work_date DESC", (employee_id,)).fetchall()
                else:
                    rows = db.execute("SELECT data_json FROM attendance ORDER BY work_date DESC").fetchall()
                return self.send_json(200, [json.loads(r["data_json"]) for r in rows])

        if path == "/api/v1/leaves":
            employee_id = parse_qs(urlparse(self.path).query).get("employee_id", [None])[0]
            with connect() as db:
                if employee_id:
                    rows = db.execute("SELECT data_json FROM leaves WHERE employee_id=? ORDER BY start_date DESC", (employee_id,)).fetchall()
                else:
                    rows = db.execute("SELECT data_json FROM leaves ORDER BY start_date DESC").fetchall()
                return self.send_json(200, [json.loads(r["data_json"]) for r in rows])

        if path == "/api/v1/payroll":
            month = parse_qs(urlparse(self.path).query).get("month", [date.today().strftime("%Y-%m")])[0]
            try:
                with connect() as db:
                    row = db.execute("SELECT value FROM system_settings WHERE key='frontend_snapshot'").fetchone()
                    snapshot = json.loads(row["value"]) if row else {}
                return self.send_json(200, calculate_payroll(snapshot, month))
            except (ValueError, TypeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path == "/api/v1/summary":
            with connect() as db:
                employees = db.execute("SELECT COUNT(*) FROM employees WHERE status='Active'").fetchone()[0]
                attendance = db.execute("SELECT COUNT(*) FROM attendance WHERE work_date=?", (date.today().isoformat(),)).fetchone()[0]
                events = db.execute("SELECT COUNT(*) FROM integration_events").fetchone()[0]
                return self.send_json(200, {
                    "active_employees": employees,
                    "attendance_records_today": attendance,
                    "integration_events": events
                })

        if path == "/api/v1/events":
            with connect() as db:
                rows = db.execute("SELECT * FROM integration_events ORDER BY id DESC LIMIT 100").fetchall()
                return self.send_json(200, [dict(r) for r in rows])

        return self.send_json(404, {"error": "Not found"})

    def do_POST(self):
        path = urlparse(self.path).path

        # Zapier Catch Hook -> attendance event
        if path == "/api/v1/zapier/attendance":
            secret = CONFIG.get("ZAPIER_WEBHOOK_SECRET", "")
            supplied = self.headers.get("X-Webhook-Secret", "")
            if not secret or not hmac.compare_digest(secret, supplied):
                return self.send_json(401, {"error": "Invalid webhook secret"})

            try:
                data = self.read_json()
                employee_id = str(data.get("employee_id") or data.get("employee_id".upper()) or "").strip()
                work_date = str(data.get("date") or date.today().isoformat()).strip()
                check_in = str(data.get("check_in") or data.get("time") or "").strip()
                event_status = str(data.get("status") or "Present").strip()
                if not employee_id or (not check_in and event_status.lower() != "absent"):
                    return self.send_json(422, {"error": "employee_id and check_in are required unless status is Absent"})
                datetime.strptime(work_date, "%Y-%m-%d")
                if check_in:
                    datetime.strptime(check_in, "%H:%M")

                with connect() as db:
                    emp = db.execute("SELECT id FROM employees WHERE id=?", (employee_id,)).fetchone()
                    if not emp:
                        save_event(db, "zapier", "attendance_rejected", data, "invalid_employee")
                        return self.send_json(422, {"error": "Invalid employee ID"})

                    db.execute("""
                        INSERT INTO attendance(employee_id,work_date,check_in,status,data_json,updated_at)
                        VALUES(?,?,?,?,?,?)
                        ON CONFLICT(employee_id,work_date) DO UPDATE SET
                        check_in=COALESCE(excluded.check_in,attendance.check_in),
                        status=CASE WHEN excluded.status='Absent' AND attendance.check_in IS NOT NULL THEN attendance.status ELSE excluded.status END,
                        data_json=CASE WHEN excluded.status='Absent' AND attendance.check_in IS NOT NULL THEN attendance.data_json ELSE excluded.data_json END,
                        updated_at=excluded.updated_at
                    """, (employee_id, work_date, check_in or None, event_status, json.dumps(data), now()))

                    save_event(db, "zapier", "attendance_received", data, "saved")
                    audit(db, "Zapier attendance received", employee_id + " " + work_date)

                return self.send_json(200, {"success": True, "employee_id": employee_id, "date": work_date, "duplicate_policy": "updated_existing_record"})
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path == "/api/v1/zapier/payroll":
            secret = CONFIG.get("ZAPIER_WEBHOOK_SECRET", "")
            supplied = self.headers.get("X-Webhook-Secret", "")
            if not secret or not hmac.compare_digest(secret, supplied):
                return self.send_json(401, {"error": "Invalid webhook secret"})
            try:
                body = self.read_json()
                month = str(body.get("month") or date.today().strftime("%Y-%m"))
                with connect() as db:
                    row = db.execute("SELECT value FROM system_settings WHERE key='frontend_snapshot'").fetchone()
                    snapshot = json.loads(row["value"]) if row else {}
                result = calculate_payroll(snapshot, month)
                with connect() as db:
                    for item in result["employees"]:
                        db.execute("""INSERT INTO payroll(employee_id,payroll_month,data_json) VALUES(?,?,?)
                            ON CONFLICT(employee_id,payroll_month) DO UPDATE SET data_json=excluded.data_json""",
                            (item["employee_id"], month, json.dumps(item, ensure_ascii=False)))
                    save_event(db, "zapier", "monthly_payroll_calculated", body, "success")
                    audit(db, "Monthly payroll calculated", month)
                return self.send_json(200, result)
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path.startswith("/api/") and not self.authorized():
            return self.send_json(401, {"error": "Authentication required"})

        if path == "/api/v1/snapshot":
            try:
                body = self.read_json()
                snapshot = body.get("snapshot")
                if not isinstance(snapshot, dict):
                    return self.send_json(422, {"error": "snapshot object is required"})

                allowed_keys = {
                    "employees", "attendance", "leaves", "shifts",
                    "adjustments", "users", "notifications",
                    "activities", "settings", "workingDays"
                }
                if not set(snapshot).issubset(allowed_keys):
                    return self.send_json(422, {"error": "Unknown snapshot fields"})

                encoded = json.dumps(snapshot, ensure_ascii=False)
                if len(encoded.encode("utf-8")) > 900_000:
                    return self.send_json(413, {"error": "Snapshot is too large"})

                with connect() as db:
                    db.execute("""
                        INSERT INTO system_settings(key,value)
                        VALUES('frontend_snapshot',?)
                        ON CONFLICT(key) DO UPDATE SET value=excluded.value
                    """, (encoded,))

                    # Keep normalized employee/attendance/leave tables in sync
                    # with the same authoritative snapshot in one transaction.
                    for item in snapshot.get("employees", []):
                        if not isinstance(item, dict):
                            continue
                        employee_id = str(item.get("id", "")).strip()
                        name = str(item.get("name", "")).strip()
                        if not employee_id or not name:
                            continue
                        salary = max(0, float(item.get("salary", 0) or 0))
                        db.execute("""
                            INSERT INTO employees(id,name,department,designation,salary,status,data_json,updated_at)
                            VALUES(?,?,?,?,?,?,?,?)
                            ON CONFLICT(id) DO UPDATE SET name=excluded.name,
                            department=excluded.department,designation=excluded.designation,
                            salary=excluded.salary,status=excluded.status,
                            data_json=excluded.data_json,updated_at=excluded.updated_at
                        """, (employee_id,name,item.get("department",""),item.get("designation",""),salary,item.get("status","Active"),json.dumps(item,ensure_ascii=False),now()))

                    for item in snapshot.get("attendance", []):
                        if not isinstance(item, dict):
                            continue
                        employee_id = str(item.get("id", "")).strip()
                        work_date = str(item.get("date", "")).strip()
                        if not employee_id or not work_date:
                            continue
                        if not db.execute("SELECT 1 FROM employees WHERE id=?", (employee_id,)).fetchone():
                            continue
                        db.execute("""
                            INSERT INTO attendance(employee_id,work_date,check_in,check_out,status,data_json,updated_at)
                            VALUES(?,?,?,?,?,?,?)
                            ON CONFLICT(employee_id,work_date) DO UPDATE SET
                            check_in=excluded.check_in,check_out=excluded.check_out,
                            status=excluded.status,data_json=excluded.data_json,updated_at=excluded.updated_at
                        """, (employee_id,work_date,item.get("in"),item.get("out"),item.get("status"),json.dumps(item,ensure_ascii=False),now()))

                    # Leaves are a snapshot collection; replace only this app's
                    # normalized projection, never employee or attendance history.
                    db.execute("DELETE FROM leaves")
                    for item in snapshot.get("leaves", []):
                        if not isinstance(item, dict):
                            continue
                        employee_id = str(item.get("id", "")).strip()
                        start_date = str(item.get("start", "")).strip()
                        end_date = str(item.get("end", "")).strip()
                        if employee_id and start_date and end_date and db.execute("SELECT 1 FROM employees WHERE id=?", (employee_id,)).fetchone():
                            db.execute("INSERT INTO leaves(employee_id,start_date,end_date,status,data_json) VALUES(?,?,?,?,?)", (employee_id,start_date,end_date,item.get("status","Pending"),json.dumps(item,ensure_ascii=False)))

                    audit(db, "Application snapshot synchronized",
                          "Frontend modules and normalized employee records saved")

                return self.send_json(200, {
                    "success": True,
                    "saved_at": now(),
                    "modules": sorted(snapshot.keys())
                })
            except (ValueError, TypeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path == "/api/v1/employees":
            try:
                data = self.read_json()
                employee_id = str(data.get("id", "")).strip()
                name = str(data.get("name", "")).strip()
                salary = float(data.get("salary", 0))
                if not employee_id or not name or salary < 0:
                    return self.send_json(422, {"error": "Valid id, name and salary are required"})
                with connect() as db:
                    db.execute("""
                        INSERT INTO employees(id,name,department,designation,salary,status,data_json,updated_at)
                        VALUES(?,?,?,?,?,?,?,?)
                        ON CONFLICT(id) DO UPDATE SET
                        name=excluded.name, department=excluded.department,
                        designation=excluded.designation, salary=excluded.salary,
                        status=excluded.status, data_json=excluded.data_json,
                        updated_at=excluded.updated_at
                    """, (employee_id, name, data.get("department",""), data.get("designation",""),
                          salary, data.get("status","Active"), json.dumps(data), now()))
                    audit(db, "Employee upsert", employee_id)
                return self.send_json(200, {"success": True, "id": employee_id})
            except (ValueError, TypeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        if path == "/api/v1/attendance":
            try:
                data = self.read_json()
                employee_id = str(data.get("employee_id", "")).strip()
                work_date = str(data.get("date", "")).strip()
                if not employee_id or not work_date:
                    return self.send_json(422, {"error": "employee_id and date are required"})
                with connect() as db:
                    if not db.execute("SELECT 1 FROM employees WHERE id=?", (employee_id,)).fetchone():
                        return self.send_json(422, {"error": "Invalid employee ID"})
                    db.execute("""
                        INSERT INTO attendance(employee_id,work_date,check_in,check_out,status,data_json,updated_at)
                        VALUES(?,?,?,?,?,?,?)
                        ON CONFLICT(employee_id,work_date) DO UPDATE SET
                        check_in=excluded.check_in,check_out=excluded.check_out,
                        status=excluded.status,data_json=excluded.data_json,updated_at=excluded.updated_at
                    """, (employee_id, work_date, data.get("check_in"), data.get("check_out"),
                          data.get("status"), json.dumps(data), now()))
                    audit(db, "Attendance upsert", employee_id + " " + work_date)
                return self.send_json(200, {"success": True, "duplicate_policy": "update"})
            except (ValueError, TypeError) as exc:
                return self.send_json(400, {"error": str(exc)})

        return self.send_json(404, {"error": "Not found"})

    def log_message(self, fmt, *args):
        print("[HRPAY]", fmt % args)

if __name__ == "__main__":
    initialize()
    host = os.environ.get("HR_HOST", "127.0.0.1")
    port = int(os.environ.get("HR_PORT", "8160"))
    print(f"HRPAY backend running at http://{host}:{port}")
    print(f"Database: {DB}")
    ThreadingHTTPServer((host, port), Handler).serve_forever()
