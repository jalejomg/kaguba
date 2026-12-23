"use strict";

const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

function statements(sql) {
  // SQLite parses the trigger bodies and statement boundaries.
  const parsed = spawnSync("python3", ["-c", `
import json, sqlite3, sys
pending = ""
statements = []
for line in sys.stdin:
    pending += line
    if sqlite3.complete_statement(pending):
        statements.append(pending)
        pending = ""
print(json.dumps(statements))
`], { input: sql, encoding: "utf8" });
  if (parsed.status !== 0) throw Error(parsed.stderr);
  return JSON.parse(parsed.stdout);
}

async function main() {
  const { startImport, advanceImport } = await import("../backend/.build/features/vocabulary/service.js");
  const seed = JSON.parse(readFileSync("data/kogui-seed.json", "utf8")).entries;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default { fetch() { return new Response(null); } };",
    compatibilityDate: "2026-12-01",
    d1Databases: ["DB"],
  }));

  try {
    const db = await runtime.getD1Database("DB");
    let reads = 0, writes = 0, workerCalls = 0;
    function measure(result) {
      reads += result.meta.rows_read;
      writes += result.meta.rows_written;
      return result;
    }
    const measured = {
      prepare(sql) {
        const prepare = (...args) => {
          const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
          return {
            bind: prepare,
            all: async () => measure(await stmt.all()),
            run: async () => measure(await stmt.run()),
            first: async () => measure(await stmt.all()).results[0] ?? null,
          };
        };
        return prepare();
      },
    };
    async function migration(name) {
      const sql = readFileSync("backend/migrations/" + name, "utf8");
      return (await db.batch(statements(sql).map(query => db.prepare(query)))).map(measure);
    }
    const files = readdirSync("backend/migrations").filter(file => file.endsWith(".sql")).sort();
    await migration(files[0]);
    await db.batch([
      db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES ('admin','qa','Admin')"),
      db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es','admin')"),
      db.prepare("UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es'"),
    ]);
    for (let i = 0; i < seed.length; i += 100) {
      await db.batch(seed.slice(i, i + 100).map(entry =>
        db.prepare("INSERT INTO entries(id,dictionary_id,word) VALUES (?,'kogui-es',?)").bind(entry.id, entry.word)));
    }

    for (const file of files.slice(1)) {
      reads = writes = 0;
      await migration(file);
      console.log(file, { reads, writes });
    }
    const backfill = db.prepare(readFileSync("backend/maintenance/backfill-words.sql", "utf8"));
    reads = writes = 0;
    let largestBatch = 0;
    let batches = 0;
    for (;;) {
      const page = measure(await backfill.all());
      assert.equal(page.results.length, 1);
      largestBatch = Math.max(largestBatch, page.meta.rows_written);
      batches++;
      if (page.results[0].complete) break;
      assert.ok(batches < 100, "Word backfill did not converge");
    }
    const retry = await backfill.all();
    assert.deepEqual(retry.results, []);
    assert.equal(retry.meta.rows_written, 0);
    const links = await db.prepare("SELECT count(*) AS linked FROM entries WHERE word_id IS NOT NULL").first();
    assert.equal(links.linked, seed.length);
    console.log("Backfill after all schema migrations", { batches, reads, writes, largestBatch });

    await db.batch([
      db.prepare("INSERT INTO languages(id,display_name) VALUES ('qa','Idioma de pruebas')"),
      db.prepare(`INSERT INTO dictionaries(id,name,source_language,target_language,admin_user_id,slug,primary_language_id,target_language_id)
        VALUES ('target','QA','kogui','qa','admin','kogui-qa','kogui','qa')`),
    ]);
    reads = writes = 0;
    let job = await startImport(measured, "target", "admin", { id: "benchmark", sourceId: "kogui-es", mode: "all" });
    const rows = [];
    let maxBatchReads = 0, maxBatchWrites = 0;
    const start = performance.now();
    while (!job.complete) {
      const before = { reads, writes };
      workerCalls++;
      try {
        job = await advanceImport(measured, "target", "admin", job.id, job.cursor);
        maxBatchReads = Math.max(maxBatchReads, reads - before.reads);
        maxBatchWrites = Math.max(maxBatchWrites, writes - before.writes);
      } catch (error) {
        if (!String(error).includes("vocabulary_import_daily_limit")) throw error;
        rows.push({ day: rows.length + 1, imported: job.imported, reads, writes, workerCalls });
        assert.equal(job.imported, rows.length * 4000);
        reads = writes = workerCalls = 0;
        // Simulate the next UTC day on the disposable database.
        await db.prepare("UPDATE vocabulary_import_budget SET utc_day=date('now','-1 day')").run();
      }
    }
    rows.push({ day: rows.length + 1, imported: job.imported, reads, writes, workerCalls });
    console.table(rows);
    const distinct = new Set(seed.map(entry => entry.word)).size;
    assert.equal(job.imported, distinct);
    assert.equal(job.skipped, 0);
    const published = await db.prepare(`SELECT count(*) AS count,count(DISTINCT word_id) AS forms,
      (SELECT revision FROM dictionaries WHERE id='target') AS revision
      FROM entries WHERE dictionary_id='target'`).first();
    assert.deepEqual(published, { count: distinct, forms: distinct, revision: distinct });
    console.log({ maxBatchReads, maxBatchWrites, totalLocalMs: Math.round(performance.now() - start) });
  } finally {
    await runtime.dispose();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
