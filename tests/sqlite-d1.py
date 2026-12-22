"""Small transactional D1 test double backed by SQLite. Reads one JSON request."""
import json
import sqlite3
import sys

request = json.load(sys.stdin)
connection = sqlite3.connect(sys.argv[1])
connection.row_factory = sqlite3.Row
connection.execute("PRAGMA foreign_keys=ON")
try:
    if request.get("init"):
        with open(request["init"], encoding="utf-8") as migration:
            connection.executescript(migration.read())
        result = []
    else:
        result = []
        connection.execute("BEGIN IMMEDIATE")
        for statement in request["statements"]:
            cursor = connection.execute(statement["sql"], statement["values"])
            rows = [dict(row) for row in cursor.fetchall()] if cursor.description else []
            result.append({"results": rows, "success": True, "meta": {"changes": max(0, cursor.rowcount)}})
        connection.commit()
    print(json.dumps(result, ensure_ascii=False))
except Exception as error:
    connection.rollback()
    print(str(error), file=sys.stderr)
    sys.exit(1)
finally:
    connection.close()
