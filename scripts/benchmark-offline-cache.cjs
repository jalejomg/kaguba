"use strict";

const { readFile } = require("node:fs/promises");
const assert = require("node:assert/strict");
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

async function main() {
  const { CHANGE_PAGE_SQL } = await import("../backend/.build/features/dictionaries/service.js");
  const seed = JSON.parse(await readFile("data/kogui-seed.json", "utf8")).entries;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default { fetch() { return new Response(null); } };",
    compatibilityDate: "2026-12-01",
    d1Databases: ["DB"],
    kvNamespaces: ["ARTIFACTS"],
  }));

  try {
    const db = await runtime.getD1Database("DB");
    const kv = await runtime.getKVNamespace("ARTIFACTS");
    await db.batch([
      db.prepare("CREATE TABLE dictionaries(id TEXT PRIMARY KEY, status TEXT, revision INT)"),
      db.prepare("CREATE TABLE applied_changes(dictionary_id TEXT, revision INT, entry_json TEXT, PRIMARY KEY (dictionary_id,revision))"),
      db.prepare("INSERT INTO dictionaries VALUES ('sparse','active',7),('empty','active',0),('bulk','active',1200)"),
    ]);
    const change = db.prepare("INSERT INTO applied_changes VALUES (?,?,?)");
    for (const [id, count] of [["sparse", 7], ["bulk", 1200]]) {
      for (let offset = 0; offset < count; offset += 80) {
        await db.batch(seed.slice(offset, Math.min(offset + 80,count)).map((entry, i) =>
          change.bind(id,offset+i+1,JSON.stringify(entry))));
      }
    }

    async function response(id, from, until, cache) {
      const result = await db.prepare("SELECT status,revision FROM dictionaries WHERE id=?").bind(id).all();
      let reads = result.meta.rows_read;
      const dictionary = result.results[0];
      if (dictionary?.status !== "active") return { body: null, reads, hits: 0, gets: 0 };
      const head = until ?? dictionary.revision;
      assert.ok(head <= dictionary.revision && from <= head);
      const empty = {dictionaryId:id,from,head,revision:from,changes:[]};
      if (from === head) return { body:empty, reads, hits:0, gets:0 };
      const key = `delta:${id}:${from}:${head}`;
      if (cache) {
        try {
          const candidate = await cache.get(key,"json");
          if (candidate?.dictionaryId === id && candidate.from === from && candidate.head === head &&
            Number.isSafeInteger(candidate.revision) && candidate.revision > from && candidate.revision <= head &&
            Array.isArray(candidate.changes) && candidate.changes.length === candidate.revision - from &&
            candidate.changes.every((item,i)=>item.revision === from+i+1 && typeof item.entry?.id === "string")) {
            return {body:candidate,reads,hits:1,gets:1};
          }
        } catch { /* The comparison uses the same D1 fallback for KV failures and misses. */ }
      }
      const page = await db.prepare(CHANGE_PAGE_SQL).bind(id,from,head,from+1).all();
      reads += page.meta.rows_read;
      const delta = page.results.map(row=>({revision:row.revision,entry:JSON.parse(row.entry_json)}));
      return { body:{...empty,revision:delta.at(-1)?.revision ?? from,changes:delta}, reads, hits:0, gets:Number(!!cache) };
    }

    const samples = [
      {name:"revision unchanged", id:"sparse",from:7},
      {name:"empty dictionary", id:"empty",from:0},
      {name:"one recent edit", id:"sparse",from:6},
      {name:"legacy seed plus seven edits", id:"sparse",from:0},
      {name:"bulk history page", id:"bulk",from:0},
    ];
    for (const sample of samples) {
      const baseline = await response(sample.id,sample.from);
      if (baseline.body.changes.length) await kv.put(`delta:${sample.id}:${sample.from}:${baseline.body.head}`,JSON.stringify(baseline.body));
    }

    const median = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(2);
    const table = [];
    for (const sample of samples) {
      const d1 = [], cached = [];
      let baseline, candidate;
      for (let repeat=0;repeat<25;repeat++) {
        let start=performance.now();
        baseline=await response(sample.id,sample.from);
        d1.push(performance.now()-start);
        start=performance.now();
        candidate=await response(sample.id,sample.from,undefined,kv);
        cached.push(performance.now()-start);
        assert.deepEqual(candidate.body,baseline.body);
      }
      table.push({workload:sample.name, rowsD1:baseline.reads, rowsKV:candidate.reads, kvReads:candidate.gets,
        bytes:Buffer.byteLength(JSON.stringify(baseline.body)), localD1ms:median(d1), localKVms:median(cached)});
    }

    const expected = await response("sparse",0);
    for (const defective of [
      {get:async ()=>null},
      {get:async ()=>({...expected.body,head:6})},
      {get:async ()=>({...expected.body,changes:[{revision:9, entry:{id:"bad"}}]})},
      {get:async ()=>{throw Error("KV temporarily unavailable");}},
    ]) {
      const actual = await response("sparse",0,undefined,defective);
      assert.equal(actual.hits,0);
      assert.deepEqual(actual.body,expected.body);
      assert.equal(actual.reads,expected.reads);
    }
    await db.prepare("UPDATE dictionaries SET status='suspended' WHERE id='sparse'").run();
    const suspended = await response("sparse",0,undefined,kv);
    assert.equal(suspended.body,null);
    assert.equal(suspended.gets,0);
    console.table(table);
    console.log("KV fallback and authoritative suspension checks passed. Timings are local, not edge latency.");
  } finally { await runtime.dispose(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
