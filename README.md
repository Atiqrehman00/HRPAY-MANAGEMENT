# HRPAY — Attendance & Payroll Management

HRPAY is a standalone employee attendance, leave, shift, reporting and payroll application.

## Project layout

- `index.html` — responsive web interface
- `assets/js/app.js` — application workflows and backend connection
- `assets/js/hrpay-enhancements.js` — payroll, absence inference, reports and backup fixes
- `backend/server.py` — Python standard-library HTTP API and SQLite persistence
- `backend/.env` — private local secrets (never commit or upload)
- `data/hrpayroll.sqlite3` — local database (never commit or upload)
- `AUTOMATION_SETUP.md` — Google Forms/Sheets and five-Zap blueprint
- `docs/SECURITY_AND_DEPLOYMENT.md` — account setup, roles and API reference
- `docs/RENDER_DEPLOYMENT.md`, `Dockerfile`, `render.yaml` — single-origin HTTPS deployment with persistent storage

## Local run (Termux)

1. Start the API from the project root. The startup script creates strong random local secrets on first run and keeps `backend/.env` private (`chmod 600`). Do not upload that file.

   ```bash
   cd /mnt/sdcard/Projects/Attendence
   bash start_backend.sh
   ```

2. Start Acode preview on port 8158 and open `index.html`.
3. On first sign-in, open the “First-time administrator setup” section in the HRPAY login screen. Use the bootstrap token from `backend/.env` (`HR_ADMIN_TOKEN`) and choose an administrator username and password of at least 12 characters.
4. Subsequent logins use the created username/password. Sessions expire after 12 hours. The bootstrap token is setup-only and is not an API bearer credential.

## Database backup

Create a consistent SQLite backup without stopping the server:

```bash
cd /mnt/sdcard/Projects/Attendence
python scripts/backup_hrpay.py
```

Backups are written to `backups/` with private file permissions. Copy important backups to secure external storage; do not commit or publicly upload them.

## Automated backend regression test

Run from the project root (uses an isolated temporary SQLite database, not the live project database):

```bash
python -m unittest discover -s tests -v
```

## Account roles

- **Admin**: full HRPAY administration, account provisioning, payroll finalization and payment status.
- **HR**: employee and HR operations, attendance/leave management, payroll calculation and reports. Cannot create HR accounts or finalize/mark payroll paid.
- **Employee**: can access only their own profile, attendance, leave applications, notifications and payroll. API authorization enforces this; hiding menu items is not the security boundary.

HR/Admin can issue targeted or all-employee notifications. Workflow events and account actions are recorded in the server-side audit log.

Create employee accounts from Employees → Create Login. One login is allowed per Employee ID. Use a unique username and a strong password of at least 12 characters. Share the credentials privately.

## Payroll policy

- Salary is employee-specific.
- Working-day denominator defaults to 26 and can be configured.
- Each missed scheduled workday deducts one day.
- Every three late arrivals deduct half a day (six lates = one day).
- Approved paid leave is excluded from absence deductions; unpaid leave is not.
- Admin can finalize a month and mark individual finalized payroll rows as paid.

## Production deployment

A single-origin Docker/Render deployment is prepared in `render.yaml`; the backend serves both the frontend and API, and stores SQLite on a persistent disk. Follow `docs/RENDER_DEPLOYMENT.md`. Render account authorization, repository connection and deployment approval still require the account owner.

## Important integration boundary

The Google Forms, Google Sheets and Zapier workflows are documented but are **not live-connected** until Google/Zapier accounts are authorized and a public HTTPS deployment is configured. Localhost URLs cannot be reached by Zapier cloud. No Gmail/email actions are used.

## Database backup and restore

Create a verified SQLite backup while the backend is running:

```bash
python scripts/backup_hrpay.py backup --keep 30
```

Backups are stored in `data/backups/` (or `$HR_BACKUP_DIR`). Restore a verified backup only after stopping the backend:

```bash
python scripts/backup_hrpay.py restore data/backups/hrpayroll-YYYYMMDD-HHMMSS-UTC.sqlite3
```

Restore automatically creates a pre-restore safety backup. Restart the backend after restore. Never commit database files or backups to Git.
