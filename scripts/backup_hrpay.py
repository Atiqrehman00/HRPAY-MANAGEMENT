#!/usr/bin/env python3
"""Safe SQLite backup/restore utility for HRPAY.

Usage:
  python scripts/backup_hrpay.py backup [--keep 30]
  python scripts/backup_hrpay.py restore /path/to/hrpay-YYYYMMDD-HHMMSS.sqlite3

Restore always creates a timestamped pre-restore safety backup first.
"""
from __future__ import annotations
import argparse
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("HR_DATA_DIR", str(ROOT / "data"))).resolve()
DB = DATA_DIR / "hrpayroll.sqlite3"
BACKUP_DIR = Path(os.environ.get("HR_BACKUP_DIR", str(DATA_DIR / "backups"))).resolve()


def stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-UTC")


def integrity(path: Path) -> None:
    if not path.is_file() or path.stat().st_size == 0:
        raise RuntimeError(f"Database file is missing or empty: {path}")
    with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as db:
        result = db.execute("PRAGMA integrity_check").fetchone()
        if not result or result[0] != "ok":
            raise RuntimeError(f"SQLite integrity check failed for {path}: {result}")
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        required = {"employees", "attendance", "leaves", "auth_users", "system_settings"}
        missing = required - tables
        if missing:
            raise RuntimeError("Not an HRPAY database; missing tables: " + ", ".join(sorted(missing)))


def copy_database(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp = destination.with_suffix(destination.suffix + ".tmp")
    if temp.exists():
        temp.unlink()
    with sqlite3.connect(source) as src, sqlite3.connect(temp) as dst:
        src.backup(dst)
        check = dst.execute("PRAGMA integrity_check").fetchone()
        if not check or check[0] != "ok":
            raise RuntimeError("Backup copy failed SQLite integrity check")
    os.replace(temp, destination)


def make_backup(keep: int) -> Path:
    integrity(DB)
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    target = BACKUP_DIR / f"hrpayroll-{stamp()}.sqlite3"
    copy_database(DB, target)
    integrity(target)
    backups = sorted(BACKUP_DIR.glob("hrpayroll-*.sqlite3"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in backups[max(1, keep):]:
        old.unlink(missing_ok=True)
    return target


def restore(source_arg: str) -> tuple[Path, Path]:
    source = Path(source_arg).expanduser().resolve()
    if source == DB or not source.is_file():
        raise RuntimeError("Restore source must be an existing backup file, not the live database")
    integrity(source)
    if DB.exists():
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        safety = BACKUP_DIR / f"hrpayroll-pre-restore-{stamp()}.sqlite3"
        copy_database(DB, safety)
        integrity(safety)
    else:
        safety = Path("")
    replacement = DB.with_suffix(".restore.tmp")
    copy_database(source, replacement)
    integrity(replacement)
    os.replace(replacement, DB)
    return source, safety


def main() -> int:
    parser = argparse.ArgumentParser(description="HRPAY SQLite backup and restore")
    sub = parser.add_subparsers(dest="command", required=True)
    backup_parser = sub.add_parser("backup", help="Create and verify a database backup")
    backup_parser.add_argument("--keep", type=int, default=30, help="Number of newest backups to retain")
    restore_parser = sub.add_parser("restore", help="Restore a verified database backup")
    restore_parser.add_argument("source", help="Path to a verified HRPAY SQLite backup")
    args = parser.parse_args()
    try:
        if args.command == "backup":
            if args.keep < 1:
                raise RuntimeError("--keep must be at least 1")
            print(f"Backup created and verified: {make_backup(args.keep)}")
        else:
            source, safety = restore(args.source)
            print(f"Restored from: {source}")
            if str(safety) != ".":
                print(f"Pre-restore safety backup: {safety}")
            print("Restart the HRPAY backend before using the restored database.")
        return 0
    except Exception as exc:
        print(f"HRPAY backup error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
