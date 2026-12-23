"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");
globalThis.crypto ||= webcrypto;
const origin = "https://platform.example.test";
const platform = "/api/platform", old = "/api/dictionaries/kogui-es";
const token = {root:"R".repeat(43),owner:"A".repeat(43),reader:"B".repeat(43),editor:"E".repeat(43),unverified:"U".repeat(43)};
const hash = value => createHash("sha256").update(value).digest("base64url");
const lang = id=>({kind:"registered",id});
const newLang = name=>({kind:"new",name,description:"Variedad descrita por la comunidad."});
const pair=(primary,target)=>({ primary, target, explanation:"Para la comunidad.", whatsapp:"+57 300 123 0000" });

async function fixture(t) {
  const {default:worker}=await import("../backend/.build/worker.js");
  const db=new TestD1();
  t.after(()=>db.close());
  const users=Object.keys(token).flatMap(id=>[
    db.prepare("INSERT INTO users(id,google_subject,display_name,email) VALUES (?,?,?,?)").bind(id,"google-"+id,id,id==="unverified"?null:id+"@example.test"),
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)").bind(hash(token[id]),id,2000000000),
    db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es',?)").bind(id),
  ]);
  await db.batch([
    ...users,
    db.prepare("INSERT INTO platform_admins(singleton,user_id) VALUES (1,'root')"),
    db.prepare("UPDATE dictionaries SET admin_user_id='owner' WHERE id='kogui-es'"),
    db.prepare("INSERT INTO dictionary_editors(dictionary_id,user_id) VALUES ('kogui-es','editor')"),
    db.prepare("INSERT INTO languages(id,display_name,name_key,search_key,code) VALUES ('en','Inglés','inglés','ingles','en')"),
  ]);
  async function call(path,user,method="GET",payload,requestOrigin=origin) {
    const headers={};
    if(user) headers.Cookie="__Host-kogui_session="+token[user];
    if(method!=="GET") Object.assign(headers,{Origin:requestOrigin,"Content-Type":"application/json"});
    const response=await worker.fetch(new Request(origin+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload)}),
      {DB:db,APP_ORIGIN:origin,GOOGLE_CLIENT_ID:"client",GOOGLE_CLIENT_SECRET:"test",ASSETS:{fetch:()=>new Response("asset")}});
    return {status:response.status,body:await response.json()};
  }
  return {call,db};
}

test("platform requests are private and unordered across pending, approved, and suspended pairs",async t=>{
  const {call,db}=await fixture(t);
  assert.equal((await call(platform+"/requests")).status,401);
  assert.equal((await call(platform+"/admin/requests","owner")).status,403);
  assert.equal((await call(platform+"/requests","unverified","POST",pair(lang("es"),lang("en")))).status,403);
  assert.equal((await call(platform+"/requests","reader","POST",pair(lang("es"),lang("en")),"https://foreign.example")).status,403);
  assert.equal((await call(platform+"/requests","reader","POST",pair(lang("en"),lang("en")))).status,400);
  const legacy=await call(platform+"/requests","reader","POST",pair(lang("es"),lang("kogui")));
  assert.deepEqual(legacy.body.conflict,{kind:"existing",slug:"kogui-es"});
  const concurrent=await Promise.all([
    call(platform+"/requests","reader","POST",pair(lang("kogui"),lang("en"))),
    call(platform+"/requests","owner","POST",pair(lang("en"),lang("kogui"))),
  ]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
  assert.deepEqual(concurrent.find(r=>r.status===409).body.conflict,{kind:"pending"});
  const request=concurrent.find(r=>r.status===201).body.id;
  const applicant=(await db.prepare("SELECT applicant_id FROM dictionary_requests WHERE id=?").bind(request).first()).applicant_id;
  const other=applicant==="reader"?"owner":"reader";
  assert.deepEqual((await call(platform+"/requests",other)).body.items,[]);
  const own=(await call(platform+"/requests",applicant)).body.items[0];
  assert.equal(own.whatsapp,undefined);
  assert.equal((await call(platform+"/admin/requests","root")).body.items[0].whatsapp,"+57 300 123 0000");
  const pending=await call(platform+"/admin/dictionaries","root","POST",
    {slug:"kogui-en",primaryId:"kogui",targetId:"en",adminEmail:"owner@example.test"});
  assert.deepEqual(pending.body.conflict,{kind:"pending"});

  const path=platform+"/admin/requests/"+request+"/decision";
  const approved=await Promise.all([call(path,"root","POST",{decision:"approve",slug:"kogui-en"}),call(path,"root","POST",{decision:"approve",slug:"kogui-en"})]);
  assert.deepEqual(approved.map(r=>r.status).sort(),[200,409]);
  const dict=(await call(platform+"/catalog/kogui-en")).body;
  assert.equal((await call("/api/dictionaries/"+dict.id+"/changes?since=0")).body.head,0);
  assert.equal((await call("/api/dictionaries/"+dict.id+"/me",applicant)).body.role,"admin");
  assert.equal((await call("/api/dictionaries/"+dict.id+"/me",other)).body.joined,false);
  assert.equal((await call(platform+"/catalog?q=ingles")).body.items[0].slug,dict.slug);
  const lifecycle=platform+"/admin/dictionaries/"+dict.id+"/status";
  assert.equal((await call(lifecycle,"root","PATCH",{status:"suspended"})).status,200);
  assert.equal((await call(platform+"/catalog/kogui-en")).status,410);
  assert.equal((await call("/api/dictionaries/"+dict.id+"/changes?since=0")).status,410);
  assert.equal((await call("/api/dictionaries/"+dict.id+"/edits",applicant,"POST",{operation:"create_entry",word:"Ajena"})).status,410);
  assert.deepEqual((await call(platform+"/requests",other,"POST",pair(lang("en"),lang("kogui")))).body.conflict,{kind:"suspended"});
  assert.equal((await call(platform+"/catalog")).body.items.some(it=>it.id===dict.id),false);
  assert.equal((await call(lifecycle,"root","PATCH",{status:"active"})).status,200);
  assert.equal((await call(platform+"/catalog/kogui-en")).status,200);
  assert.equal((await call(platform+"/requests",applicant)).body.items[0].slug,"kogui-en");
});

test("language resolution and privileged decisions are atomic and audited",async t=>{
  const {call,db}=await fixture(t);
  const request=(await call(platform+"/requests","reader","POST",pair(newLang("Lengua de prueba"),lang("es")))).body.id;
  const path=platform+"/admin/requests/"+request+"/decision";
  const proposal={decision:"approve",slug:"kogui-es",primary:{kind:"new",id:"test-lang",name:"Lengua de prueba"}};
  assert.equal((await call(path,"root","POST",proposal)).status,409);
  assert.equal(await db.prepare("SELECT id FROM languages WHERE id='test-lang'").first(),null);
  assert.equal((await call(platform+"/requests","reader")).body.items[0].status,"pending");
  assert.equal((await call(path,"root","POST",{...proposal,slug:"test-lang-es"})).status,200);
  assert.equal((await call(platform+"/catalog/test-lang-es")).body.primaryId,"test-lang");
  const rejectId=(await call(platform+"/requests","owner","POST",pair(lang("test-lang"),lang("en")))).body.id;
  assert.equal((await call(platform+"/admin/requests/"+rejectId+"/decision","root","POST",{decision:"reject",reason:"Falta contexto"})).status,200);
  assert.equal((await call(platform+"/requests","owner")).body.items[0].reason,"Falta contexto");
  const audits=(await call(platform+"/admin/audit","root")).body.items;
  assert.deepEqual(audits.map(row=>row.action).sort(),["bootstrap","language.register","request.approve","request.reject"]);
  assert.ok(audits.every(row=>!row.details.includes("WhatsApp") && !row.details.includes("+57")));
});

test("global authority works without dictionary membership and transfer preserves other editors",async t=>{
  const {call,db}=await fixture(t);
  const created=await call(platform+"/admin/dictionaries","root","POST",
    {slug:"es-en",primaryId:"es",targetId:"en",adminEmail:"owner@example.test"});
  assert.equal(created.status,201);
  const id=created.body.id, scope="/api/dictionaries/"+id;
  assert.equal(await db.prepare("SELECT 1 FROM dictionary_users WHERE dictionary_id=? AND user_id='root'").bind(id).first(),null);
  assert.equal((await call(scope+"/me","root")).body.role,"admin");
  assert.equal((await call(scope+"/join","editor","POST",{})).status,200);
  assert.equal((await call(scope+"/members/editor","root","PATCH",{role:"editor"})).status,200);
  const edit=await call(scope+"/edits","root","POST",{operation:"create_entry",word:"Hola"});
  assert.equal(edit.status,201);
  const entry=(await call(scope+"/changes?since=0")).body.changes[0].entry;
  assert.equal((await call(old+"/entries/"+entry.id)).status,404);
  const proposal=(await call(scope+"/proposals","editor","POST",{operation:"create_entry",word:"Adiós"})).body;
  assert.equal((await call(scope+"/proposals/"+proposal.id+"/review","root","POST",{version:1,decision:"approve"})).body.status,"applied");
  const mine=(await call(scope+"/proposals","root","POST",{operation:"create_entry",word:"Revisión"})).body;
  assert.equal((await call(scope+"/proposals/"+mine.id+"/review","root","POST",{version:1,decision:"approve"})).status,409);
  const transfer=platform+"/admin/dictionaries/"+id+"/transfer";
  assert.equal((await call(transfer,"root","POST",{email:"unverified@example.test"})).status,400);
  assert.equal((await call(transfer,"root","POST",{email:"reader@example.test"})).status,200);
  assert.equal((await call(scope+"/me","reader")).body.role,"admin");
  assert.equal((await call(scope+"/me","owner")).body.role,"reader");
  assert.equal((await call(scope+"/me","editor")).body.role,"editor");
  assert.equal((await call(scope+"/members","owner")).status,403);
  assert.equal((await call(scope+"/members","root")).status,200);
});
