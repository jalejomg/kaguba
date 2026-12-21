"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
test("seed chunks import all entries and can be retried without changing existing data", () => {
  const generate = spawnSync(process.execPath, ["scripts/generate-seed-sql.cjs"], { encoding: "utf8" });
  assert.equal(generate.status, 0, generate.stderr);
  const script = [
    "import json, sqlite3, pathlib",
    "db=sqlite3.connect(':memory:')",
    "db.execute('PRAGMA foreign_keys=ON')",
    "db.executescript(pathlib.Path('backend/migrations/0001_initial.sql').read_text())",
    "files=sorted(pathlib.Path('backend/seed/generated').glob('*.sql'))",
    "for f in files: db.executescript(f.read_text())",
    "seed=json.loads(pathlib.Path('data/kogui-seed.json').read_text())",
    "assert db.execute('select count(*) from entries').fetchone()[0] == len(seed['entries'])",
    "assert db.execute('select count(*) from translations').fetchone()[0] == sum(len(e['translations']) for e in seed['entries'])",
    "db.execute(\"update entries set word='edited' where id='kogui-es-e000001'\")",
    "for f in files: db.executescript(f.read_text())",
    "assert db.execute(\"select word from entries where id='kogui-es-e000001'\").fetchone()[0]=='edited'",
    "print('ok')"
  ].join("\n");
  const result = spawnSync("python3", ["-c", script], { encoding: "utf8", maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ok/);
});
