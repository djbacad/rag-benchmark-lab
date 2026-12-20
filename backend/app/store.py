"""Persist experiment snapshots locally. In-flight token deltas stay in memory."""

import json
import sqlite3
from contextlib import closing
from copy import deepcopy
from datetime import UTC, datetime
from threading import RLock
from uuid import uuid4

from .library import LAB

LOCK = RLock()
active = {}


def new_id():
    return uuid4().hex[:16]


def now():
    return datetime.now(UTC).isoformat()


def connection():
    LAB.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(LAB / "runs.sqlite3", timeout=10)


def initialize():
    with closing(connection()) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, created TEXT, body TEXT)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY, created TEXT, body TEXT)"
        )
        for table in ("runs", "batches"):
            for key, raw in db.execute(
                f"SELECT id,body FROM {table} WHERE json_extract(body,'$.done')=0"
            ):
                record = json.loads(raw)
                record.update(done=True, error="Interrupted by server restart.")
                db.execute(f"UPDATE {table} SET body=? WHERE id=?", (json.dumps(record), key))


def save(record, table="runs"):
    with LOCK, closing(connection()) as db, db:
        db.execute(
            f"INSERT OR REPLACE INTO {table} VALUES (?,?,?)",
            (record["id"], record["created"], json.dumps(record)),
        )


def get(key, table="runs"):
    with LOCK, closing(connection()) as db:
        if key in active:
            return deepcopy(active[key])
        row = db.execute(f"SELECT body FROM {table} WHERE id=?", (key,)).fetchone()
        return json.loads(row[0]) if row else None


def summary(run):
    result = {k: v for k, v in run.items() if k != "results"}
    result["results"] = {
        key: {k: v for k, v in r.items() if k not in ("hits", "sources", "citations", "answer")}
        for key, r in run["results"].items()
        if key != "reference"
    }
    return result


def history(table="runs", batch=None):
    # Keep full evidence and answers off the history polling path.
    column = "body"
    if table == "runs":
        paths = [
            f"'$.results.{m}.{field}'"
            for m in ("pageindex", "vector")
            for field in ("hits", "sources", "citations", "answer")
        ]
        column = "json_remove(body, '$.results.reference', " + ",".join(paths) + ")"
    query = f"SELECT {column} FROM {table}"
    if batch:
        query += " WHERE json_extract(body,'$.batch')=?"
    with LOCK, closing(connection()) as db:
        rows = db.execute(query + " ORDER BY created DESC", (batch,) if batch else ())
        records = [json.loads(row[0]) for row in rows]
    return [summary(r) for r in records] if table == "runs" else records
