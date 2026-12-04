import json, os, sqlite3, secrets, hmac, hashlib
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from datetime import datetime, date
from urllib.parse import urlparse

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
                if not employee_id or not check_in:
                    return self.send_json(422, {"error": "employee_id and check_in are required"})
                datetime.strptime(work_date, "%Y-%m-%d")
                datetime.strptime(check_in, "%H:%M")

                with connect() as db:
                    emp = db.execute("SELECT id FROM employees WHERE id=?", (employee_id,)).fetchone()
                    if not emp:
                        save_event(db, "zapier", "attendance_rejected", data, "invalid_employee")
                        return self.send_json(422, {"error": "Invalid employee ID"})

                    db.execute("""
                        INSERT INTO attendance(employee_id,work_date,check_in,data_json,updated_at)
                        VALUES(?,?,?,?,?)
                        ON CONFLICT(employee_id,work_date) DO UPDATE SET
                        check_in=excluded.check_in,
                        data_json=excluded.data_json,
                        updated_at=excluded.updated_at
                    """, (employee_id, work_date, check_in, json.dumps(data), now()))

                    save_event(db, "zapier", "attendance_received", data, "saved")
                    audit(db, "Zapier attendance received", employee_id + " " + work_date)

                return self.send_json(200, {"success": True, "employee_id": employee_id, "date": work_date, "duplicate_policy": "updated_existing_record"})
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
                    audit(db, "Application snapshot synchronized",
                          "Frontend modules saved to central database")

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
