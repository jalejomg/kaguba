"use strict";
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

class Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  async first() { return this.db.execute([this])[0].results[0] || null; }
  async all() { return this.db.execute([this])[0]; }
  async run() { return this.db.execute([this])[0]; }
}
class TestD1 {
  constructor() {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "kogui-test-"));
    this.file = path.join(this.dir, "test.sqlite");
    this.call({ init: path.resolve("backend/migrations/0001_initial.sql") });
  }
  call(data) {
    const result = spawnSync("python3", [path.resolve("tests/sqlite-d1.py"), this.file], {
      input: JSON.stringify(data), encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0) throw Error("D1_ERROR: " + (result.stderr || result.error));
    return JSON.parse(result.stdout);
  }
  execute(statements) { return this.call({ statements: statements.map(({ sql, values }) => ({ sql, values })) }); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { return this.execute(statements); }
  close() { fs.rmSync(this.dir, { recursive: true, force: true }); }
}
module.exports = { TestD1 };
