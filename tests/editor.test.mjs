import test from "node:test";
import assert from "node:assert/strict";
import { LessonChanges, editorRequest, snapshot } from "../lesson-editor.js";
import { homeworkSlot } from "../security.js";
import { times } from "../schedule-tools.mjs";

test("swap a parallel slot, move to a free slot, reverse, keep homework and reject stale edits",async t => {
  const group = "ПОЕ-252 _АНГ_", date = "2026-12-09", day = "СРЕДА";
  const record = (pair,subject) => ({pair,subject,week:15,day,time:times[pair-1],type:"Практика",room:"",teacher:"",subgroup:""});
  const base = [record(1,"А"),record(1,"Б"),record(2,"В")];
  const instructor = "Преподаватель", second = "Б";
  const extra = [{ ...record(1,"Язык"),teacher:instructor },{ ...record(1,"История"),teacher:"Коллега" }];
  const index = {groups:{[group]:"group.json",[second]:"second.json"},teachers:{[instructor]:"teacher.json"},weeks:{15:{start:"2026-12-07",end:"2026-12-12"}}};
  t.mock.method(globalThis,"fetch",async url => Response.json(url.pathname.endsWith("index.json") ? index :
    url.pathname.endsWith("teacher.json") ? [{group:second}] : url.pathname.endsWith("second.json") ? extra : base));
  const map = new Map(), storage = {
    transaction: fn => fn(storage), get:k=>map.get(k), put:(k,v)=>map.set(k,v),delete:k=>map.delete(k),
    list:({prefix})=>new Map([...map].filter(([k])=>k.startsWith(prefix)))
  };
  const db = new LessonChanges({storage,blockConcurrencyWhile:fn=>fn()});
  const env = {LESSON_CHANGES:{idFromName:n=>n,get:()=>({fetch:(url,opts)=>db.fetch(new Request(url,opts))})}};
  const change = (revision,body) => editorRequest(new Request("https://local.invalid/admin/lessons",{
    method:"POST",body:JSON.stringify({revision,group,date,...body})
  }),env,true);
  const move = (revision,from,to) => change(revision,{action:"move",from,to});
  assert.equal((await move(0,1,9)).status,400);
  const first = await (await move(0,1,2)).json();
  assert.equal(first.revision,1);
  assert.deepEqual(first.lessons.filter(l=>l.pair===2).map(l=>l.subject).sort(),["А","Б"]);
  assert.ok(first.lessons.every(l=>l.time===times[l.pair-1]));
  assert.equal((await move(0,1,2)).status,409);
  const key = "hw:"+group.toLowerCase()+":15";
  assert.equal(homeworkSlot(await snapshot(env),key,"СРЕДА_1_А"),"СРЕДА_2_А");
  assert.equal((await move(1,2,4)).status,200);
  assert.equal(homeworkSlot(await snapshot(env),key,"СРЕДА_4_А",true),"СРЕДА_1_А");
  await move(2,4,2);
  const original = await (await move(3,2,1)).json();
  assert.deepEqual(original.changes,[]);
  assert.deepEqual(original.lessons,base.map(item => ({...item,group})));
  await change(4,{action:"add",lesson:record(3,"Г")});
  const moved = await (await move(5,3,5)).json();
  assert.equal(moved.lessons.find(l=>l.subject==="Г").pair,5);
  assert.equal(moved.changes.length,1);
  const teacherChange = (revision,body) => editorRequest(new Request("https://local.invalid/admin/lessons",{
    method:"POST",body:JSON.stringify({revision,instructor,date,...body})
  }),env,true);
  const added = await (await teacherChange(6,{action:"add",group,lesson:{...record(2,"Курс"),teacher:instructor}})).json();
  assert.equal(added.lessons.length,2);
  const swapped = await (await teacherChange(7,{action:"move",from:1,to:2})).json();
  assert.equal(swapped.lessons.find(l=>l.group===group).pair,1);
  assert.equal(swapped.lessons.find(l=>l.group===second).pair,2);
  const groupView = await (await editorRequest(new Request("https://local.invalid/admin/lessons?group="+encodeURIComponent(second)),env,true)).json();
  assert.equal(groupView.lessons.find(l=>l.teacher==="Коллега").pair,1);
  assert.equal(groupView.lessons.find(l=>l.teacher===instructor).pair,2);
});
