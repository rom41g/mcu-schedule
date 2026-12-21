import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import worker, { PrivateState } from "../worker.js";
import { adminSender, loginCode, readHomework } from "../security.js";
import { Script } from "node:vm";

const origin = "https://local.invalid";
function fixture() {
  const values = new Map(), kv = new Map();
  const env = {
    ADMIN_TG_ID: "123", TG_TOKEN: "test",
    STATS_KV: {
      get: async k => structuredClone(kv.get(k)),
      put: async (k, v) => kv.set(k, JSON.parse(v))
    }
  };
  const storage = {
    get: k => structuredClone(values.get(k)),
    put(k,v) {
      if (typeof k === "string") values.set(k,structuredClone(v));
      else for (const [key, val] of Object.entries(k)) this.put(key,val);
    },
    delete: key => values.delete(key),
    transaction: fn => fn(storage), getAlarm() {}, setAlarm() {}
  };
  let queue = Promise.resolve();
  const obj = new PrivateState({storage, blockConcurrencyWhile(fn) { return queue = queue.then(fn); }}, env);
  env.PRIVATE_STATE = {idFromName: n => n, get: () => ({ fetch: (url, opts) => obj.fetch(new Request(url,opts)) })};
  const call = (path, body, headers = {}) => worker.fetch(new Request(origin + path, { headers,
    ...(body === undefined ? {} : { method:"POST", body: typeof body === "string" ? body : JSON.stringify(body) })
  }), env);
  return { env, call, values, kv, storage };
}
test("private admin only, single-use login, expiry and same-origin writes", async () => {
  const { call, env, values } = fixture();
  const msg = { chat:{type:"private",id:123},from:{id:123} };
  assert.ok(adminSender(msg,env));
  assert.ok(!adminSender({...msg,from:{id:321}},env));
  assert.ok(!adminSender({...msg,chat:{type:"group",id:123}},env));
  for (const path of ["/admin","/admin/lessons","/admin/hw-list","/admin/broadcast","/admin/maintenance"])
    assert.equal((await call(path)).status,403);
  const code = await loginCode(env);
  const exchange = () => call("/admin/login",code,{origin});
  const result = await exchange();
  assert.equal(result.status,204);
  assert.equal((await exchange()).status,403);
  const cookie = result.headers.get("set-cookie");
  assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
  const headers = {cookie:cookie.split(";")[0]};
  assert.equal((await call("/admin/hw-action",{},headers)).status,403);
  const dashboard = await call("/admin",undefined,headers);
  assert.equal(dashboard.status,200);
  const html = await dashboard.text();
  assert.ok(!html.includes(code) && !html.includes("ADMIN_KEY"));
  for (const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(script);
  for (const record of values.values()) record.until = 0;
  assert.equal((await call("/admin",undefined,headers)).status,403);
});
test("unsigned requests do not authorize a webhook or homework edit",async () => {
  const { call } = fixture();
  assert.equal((await call("/",{})).status,401);
  assert.equal((await call("/",{type:"confirmation"})).status,401);
  assert.equal((await call("/api/hw",{},{Authorization:"tma user=test"})).status,401);
  assert.equal((await call("/api/hw",{author:{id:"123"}})).status,401);
});
function telegram(id) {
  const data = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id})});
  const key = createHmac("sha256","WebAppData").update("test").digest();
  data.set("hash",createHmac("sha256",key).update([...data].map(x=>x.join("=")).join("\n")).digest("hex"));
  return {Authorization:"tma "+data};
}
test("owner, signed admin, concurrent writes, legacy reads and failed writes", async t => {
  const { call, env, kv, storage } = fixture();
  const group = "ПОЕ-252 _АНГ_";
  const lessons = JSON.parse(readFileSync(new URL("../data/groups/ПОЕ-252__АНГ_.json",import.meta.url)));
  t.mock.method(globalThis,"fetch",async () => Response.json(lessons));
  const l = lessons[0];
  const lessonKey = [l.day,l.pair,l.subject.replace(/\s+/g,"_")].join("_");
  const key = "hw:"+group.toLowerCase()+":"+l.week;
  const post = (h, props={}) => call("/api/hw",{group,week:l.week,lessonKey,text:"test",...props},h);
  const owner = {Authorization:"Bearer "+crypto.randomUUID()};
  const other = {Authorization:"Bearer "+crypto.randomUUID()};
  const get = async h => (await (await call("/api/hw?group="+encodeURIComponent(group)+"&week="+l.week,undefined,h)).json())[lessonKey];
  kv.set(key,{[lessonKey]:{text:"old",author:{platform:"web",id:"legacy"}}});
  assert.equal((await post(owner,{author:{id:"legacy"}})).status,403);
  assert.equal((await post(telegram(123),{isDelete:true})).status,200);
  assert.equal(await get(),undefined);
  const writes = await Promise.all([post(owner),post(other)]);
  assert.deepEqual(writes.map(r=>r.status).sort(),[200,403]);
  const author = writes[0].ok ? owner : other;
  assert.equal((await get(author)).canEdit,true);
  assert.equal((await get()).canEdit,false);
  assert.equal((await get()).author.id,undefined);
  assert.equal((await post(telegram(456))).status,403);
  storage.transaction = () => { throw Error("offline"); };
  assert.equal((await post(author,{text:"changed"})).status,503);
  assert.equal((await readHomework(env,key))[lessonKey].text,"test");
});
