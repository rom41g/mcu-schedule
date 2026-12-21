import catalog from "./data/index.json" with { type: "json" };
import joint from "./data/joint.json" with { type: "json" };
import { source, snapshot } from "./lesson-editor.js";
import { activeChanges, groupLessons } from "./schedule-tools.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff"
};
export function validTarget(role, target) {
  return typeof target === "string" && (role === "student"
    ? Object.hasOwn(catalog.groups, target.toUpperCase())
    : role === "teacher" && Object.hasOwn(catalog.teachers, target));
}
export function adminSender(message, env) {
  return message?.chat?.type === "private" && message.chat.id === message.from?.id &&
    Number.isSafeInteger(message.chat.id) && message.chat.id > 0 &&
    String(message.chat.id) === env.ADMIN_TG_ID;
}
function error(status, message) {
  return Response.json({ error: message }, { status });
}
function store(env, op, args = {}) {
  const binding = env.PRIVATE_STATE;
  const name = ["issue", "exchange", "check"].includes(op) ? "sessions" : "homework";
  return binding.get(binding.idFromName(name)).fetch("https://internal/" + op,
    { method: "POST", body: JSON.stringify(args) });
}
export async function loginCode(env) {
  const response = await store(env, "issue");
  if (!response.ok) throw new Error("Login unavailable");
  return (await response.json()).code;
}
export async function adminGate(request, env) {
  const url = new URL(request.url);
  const denied = () => new Response("Для входа отправьте /admin боту в личном чате.", { status: 403, headers: privateHeaders });
  if (!/^[1-9]\d*$/.test(env.ADMIN_TG_ID || "") || url.searchParams.has("key")) return denied();
  if (request.method !== "GET" && (request.method !== "POST" || request.headers.get("Origin") !== url.origin)) return denied();
  if (url.pathname === "/admin/login") {
    if (request.method === "GET") return new Response(
      '<!doctype html><meta charset="utf-8"><title>Вход</title><body>Вход…<script>' +
      'const code=location.hash.slice(1);history.replaceState(null,"","/admin/login");' +
      'fetch("/admin/login",{method:"POST",body:code}).then(r=>{if(!r.ok)throw Error();location.replace("/admin")})' +
      '.catch(()=>document.body.textContent="Запросите новую ссылку командой /admin в личном чате с ботом.")</script>',
      { headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8" } });
    const code = await request.text();
    if (!uuid.test(code)) return denied();
    const res = await store(env, "exchange", { code });
    if (!res.ok) return denied();
    const { session } = await res.json();
    return new Response(null, { status: 204, headers: { ...privateHeaders,
      "Set-Cookie": "__Host-mgpu=" + session + "; Path=/; Max-Age=1800; Secure; HttpOnly; SameSite=Strict" } });
  }
  const session = request.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-mgpu=([^;]+)/)?.[1];
  if (!uuid.test(session) || !(await store(env, "check", { session })).ok) return denied();
  return null;
}

const keyFor = (group, week) => "hw:" + group.toLowerCase() + ":" + week;
function visible(item, caller) {
  const author = item.author;
  const signed = author?.platform === "tg" && /^tg_\d+$/.test(author.id);
  return {
    text: item.text, updated_at: item.updated_at, is_joint: item.is_joint, joint_groups: item.joint_groups,
    author: { platform: signed ? "tg" : "web", badge: signed ? author.badge : "Студент",
      is_admin: !!(signed && author.is_admin && item.verifiedAuthor) },
    canEdit: !!caller && (caller.is_admin || (caller.id === author?.id && (signed || item.verifiedAuthor === true)))
  };
}

// Only the Worker binding can reach this object. One queue spans all joint groups.
export class PrivateState {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.db = ctx.storage;
    this.env = env;
  }
  async alarm() {
    const now = Date.now();
    const keys = await this.db.list({ prefix: "auth:" });
    for (const [key, record] of keys) if (record.until <= now) await this.db.delete(key);
    if (keys.size) await this.db.setAlarm(now + 1800000);
  }
  async read(key) {
    if (!/^hw:[^:]+:\d+$/.test(key)) throw new Error("Invalid key");
    const rows = (await this.db.get(key)) ?? (await this.env.STATS_KV.get(key, "json")) ?? {};
    if (typeof rows !== "object" || Array.isArray(rows)) throw new Error("Invalid records");
    return rows;
  }
  async fetch(request) {
    const op = new URL(request.url).pathname.slice(1);
    const args = await request.json();
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const now = Date.now();
        const admin = this.env.ADMIN_TG_ID;
        if (op === "issue") {
          const code = crypto.randomUUID();
          if (await this.db.getAlarm() == null) await this.db.setAlarm(now + 1800000);
          await this.db.put("auth:code:" + code, { admin, until: now + 180000 });
          return Response.json({ code });
        }
        if (op === "exchange" || op === "check") {
          const key = op === "check" ? "auth:session:" + args.session : "auth:code:" + args.code;
          const record = await this.db.get(key);
          if (!admin || record?.admin !== admin || record.until <= now) return error(403, "Вход истёк");
          if (op === "check") return Response.json(true);
          const session = crypto.randomUUID();
          await this.db.transaction(async tx => {
            await tx.delete(key);
            await tx.put("auth:session:" + session, { admin, until: now + 1800000 });
          });
          return Response.json({ session });
        }
        if (op === "keys") return Response.json([... (await this.db.list({ prefix: "hw:" })).keys()]);
        if (op === "read") return Response.json(await this.read(args.key));
        if (op === "save") return await this.save(args);
        return error(404, "Неизвестный запрос");
      } catch {
        return error(503, "Хранилище временно недоступно");
      }
    });
  }
  async save({ keys, lessonKey: requested, aliases = {}, text, isDelete, caller, panel, signAsAdmin }) {
    if (!isDelete && (typeof text !== "string" || !text.trim() || text.trim().length > 1000))
      return error(400, "Введите от 1 до 1000 символов");
    const updates = {};
    let result;
    for (const key of keys) {
      const lessonKey = aliases[key] || requested;
      const rows = await this.read(key);
      const old = Object.hasOwn(rows, lessonKey) ? rows[lessonKey] : null;
      if (panel && !old) return error(404, "Задание не найдено");
      if (old && !visible(old, caller).canEdit) return error(403, "Изменять задание может только автор или администратор");
      if (isDelete) delete rows[lessonKey];
      else {
        const preserve = panel && !signAsAdmin;
        result = {
          text: text.trim(), updated_at: new Date().toLocaleString("ru-RU", { timeZone: "Europe/Moscow",
            month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }),
          author: preserve ? old.author : caller, verifiedAuthor: preserve ? !!old.verifiedAuthor : true,
          is_joint: panel ? old.is_joint : keys.length > 1,
          joint_groups: panel ? old.joint_groups : keys.map(k => k.split(":")[1].toUpperCase())
        };
        rows[lessonKey] = result;
      }
      updates[key] = rows;
    }
    // Empty maps intentionally mask legacy KV entries after the last deletion.
    await this.db.transaction(async tx => { await tx.put(updates); });
    return Response.json({ ok: true, success: true, deleted: !!isDelete, data: result && visible(result, caller) });
  }
}

// Translate between current pair numbers and stable storage keys, including swaps.
export function homeworkSlot(state, key, lessonKey, toStorage = false) {
  const [, group, week] = key.split(":");
  const [day, pair, ...rest] = lessonKey.split("_");
  const range = catalog.weeks[week];
  const order = state.orders?.find(o => o.group.toLowerCase() === group && String(o.week) === week &&
    o.day === day && range && o.date >= range.start && o.date <= range.end);
  if (!order) return lessonKey;
  const pairs = order.subjects?.[rest.join("_")];
  if (!Array.isArray(pairs)) return lessonKey;
  const mapped = toStorage ? pairs[Number(pair)-1] : pairs.indexOf(Number(pair)) + 1;
  return mapped ? [day, mapped, ...rest].join("_") : lessonKey;
}

export async function readHomework(env, key, state) {
  const res = await store(env, "read", { key });
  if (!res.ok) throw new Error("Homework unavailable");
  const rows = await res.json();
  const saved = state || await snapshot(env);
  return Object.fromEntries(Object.entries(rows).map(([k, v]) => [homeworkSlot(saved, key, k), v]));
}
export async function homeworkKeys(env) {
  const res = await store(env, "keys");
  if (!res.ok) throw new Error("Homework unavailable");
  const keys = new Set(await res.json());
  let cursor;
  do {
    const page = await env.STATS_KV.list({ prefix: "hw:", cursor });
    for (const { name } of page.keys) if (/^hw:[^:]+:\d+$/.test(name)) keys.add(name);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return [...keys].map(name => ({ name }));
}
export async function panelHomework(request, env) {
  const { storeKey, lessonKey, text, isDelete, signAsAdmin } = await request.json();
  if (typeof storeKey !== "string" || !/^hw:[^:]+:\d+$/.test(storeKey) || typeof lessonKey !== "string" ||
      Object.hasOwn(Object.prototype, lessonKey)) return error(400, "Неверные параметры");
  return store(env, "save", { keys: [storeKey], lessonKey: homeworkSlot(await snapshot(env), storeKey, lessonKey, true), text, isDelete: isDelete === true,
    panel: true, signAsAdmin: signAsAdmin === true,
    caller: { id: "tg_" + env.ADMIN_TG_ID, platform: "tg", badge: "Админ", is_admin: true } });
}
async function identity(request, env, verify) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("tma ") && env.TG_TOKEN) {
    const user = await verify(auth.slice(4), env.TG_TOKEN);
    if (Number.isSafeInteger(user?.id) && user.id > 0)
      return { id: "tg_" + user.id, platform: "tg", badge: user.username ? "@" + user.username : "Студент",
        is_admin: String(user.id) === env.ADMIN_TG_ID };
  }
  if (auth.startsWith("Bearer ") && uuid.test(auth.slice(7))) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(auth.slice(7)));
    return { id: "browser:v2:" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""),
      badge: "Студент", platform: "web", is_admin: false };
  }
  return null;
}
export async function homework(request, env, verify) {
  const caller = await identity(request, env, verify);
  const writing = request.method === "POST";
  if (writing && !caller) return error(401, "Откройте расписание заново для подтверждения входа");
  const input = writing ? await request.json().catch(() => null) : Object.fromEntries(new URL(request.url).searchParams);
  const group = typeof input?.group === "string" && input.group.trim().toUpperCase();
  const week = String(input?.week);
  if (!validTarget("student", group) || !Object.hasOwn(catalog.weeks, week)) return error(400, "Проверьте группу и неделю");
  if (!writing) {
    const rows = await readHomework(env, keyFor(group, week));
    return Response.json(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, visible(v, caller)])));
  }
  const { lessonKey, text, isDelete } = input;
  const [base, saved] = await Promise.all([source(env, "groups/" + encodeURIComponent(catalog.groups[group])), snapshot(env)]);
  const lessons = groupLessons(group, base, activeChanges(catalog.weeks, saved.changes), joint);
  const clean = value => String(value || "").trim().replace(/\s+/g, "_");
  const lesson = lessons.find(l => String(l.week) === week &&
    [l.day, l.pair, clean(l.subject), clean(l.subgroup)].filter(Boolean).join("_") === lessonKey);
  if (!lesson) return error(400, "Пара не найдена в расписании");
  const keys = lesson.all_joint_groups.map(g => keyFor(g, week));
  const aliases = Object.fromEntries(keys.map(k => [k, homeworkSlot(saved, k, lessonKey, true)]));
  return store(env, "save", { keys, aliases, lessonKey, text,
    isDelete: isDelete === true, caller });
}
