"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

test("v3 migrates the full seed and legacy history across concurrent and retried writes", () => {
  const result = spawnSync("python3", ["tests/vocabulary-migration.py"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /26010 seed entries/);
});
