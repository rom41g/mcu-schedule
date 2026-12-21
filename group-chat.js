import { readHomework } from "./security.js";
import { snapshot } from "./lesson-editor.js";
import { activeChanges, groupLessons } from "./schedule-tools.mjs";

// All chat dates and delivery times are Moscow time (UTC+3).
const prefix = "tg:group:";
const days = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const setup = "Администратор чата может подключить расписание командой /setgroup ПОЕ-252 или /setgroup ПОЕ-252 08:15. Время московское, шаг 15 минут. По умолчанию — 07:30.";
const help = [
  "📚 Расписание ИИЯ МГПУ",
  setup,
  "В чате с темами отправьте /setgroup в нужной теме. Команды и рассылка будут работать только там. Чтобы перенести бота, повторите настройку в другой теме.",
  "/schedule — пары сегодня\n/schedule 21.12 — на конкретную дату (можно с годом)\n/tomorrow — ближайший день с занятиями начиная с завтра\n/homework — ДЗ на эту неделю\n/homework next — ДЗ на следующую неделю",
  "/stop — отключить рассылку (для администраторов). Чтобы снова включить её, отправьте /setgroup с группой."
].join("\n\n");

export async function tgCall(token, method, payload) {
  const res = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  let body = null;
  try { body = await res.json(); } catch {}
  return { ok: res.ok && body && body.ok, status: res.status, body };
}

function code(name) {
  return name.trim().replace(/\s+_.*_$/, "").toUpperCase().replace(/[–—‑]/g, "-");
}

function moscow(timestamp, offset = 0) {
  return new Date(timestamp + (3 + 24 * offset) * 3600000);
}

function parseDate(input, today) {
  const match = input.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  let year = today.getUTCFullYear();
  // Prefer the nearby calendar year across the winter break.
  if (match[3]) year = Number(match[3]);
  else if (today.getUTCMonth() - month > 6) year++;
  else if (month - today.getUTCMonth() > 6) year--;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date;
}

function weekAt(index, date) {
  const iso = date.toISOString().slice(0, 10);
  return Object.entries(index.weeks).find(([, range]) => range.start <= iso && iso <= range.end);
}

// Share the catalog, session and per-group files within one cron run.
function catalog(env) {
  const requests = new Map();
  async function load(path) {
    if (path === "changes") return snapshot(env);
    const url = new URL(path, env.PUBLIC_APP_URL || "https://www.mcu-schedule.ru/");
    const response = await fetch(url, { cf: { cacheEverything: true, cacheTtl: 300 } });
    if (!response.ok) throw new Error("Schedule HTTP " + response.status);
    return response.json();
  }
  return path => {
    if (!requests.has(path)) requests.set(path, load(path));
    return requests.get(path);
  };
}

function nextLessonDate(index, regular, exams, from) {
  let next;
  function consider(iso) {
    if (iso >= from && (!next || iso < next)) next = iso;
  }
  for (const item of regular) {
    if (item.type === "Инфо") continue;
    const range = index.weeks[item.week];
    if (!range || range.end < from) continue;
    const weekday = days.findIndex(day => day.toUpperCase() === item.day);
    if (weekday < 0) continue;
    const date = new Date(range.start);
    const offset = (weekday - date.getUTCDay() + 7) % 7;
    date.setUTCDate(date.getUTCDate() + offset);
    const iso = date.toISOString().slice(0, 10);
    if (iso <= range.end) consider(iso);
  }
  for (const exam of exams) consider(exam.date);
  return next;
}

async function schedule(read, group, date, { automatic = false, upcoming = false } = {}) {
  const requested = date.toISOString().slice(0, 10);
  const index = await read("data/index.json");
  const file = index.groups[group];
  if (!file) return automatic ? "" : "Группа не найдена. " + setup;
  const [base, session, saved, joint] = await Promise.all([
    upcoming || weekAt(index, date) ? read("data/groups/" + encodeURIComponent(file)) : [],
    read("session.json").catch(() => null),
    read("changes"),
    read("data/joint.json").catch(() => null)
  ]);
  const regular = groupLessons(group, base, activeChanges(index.weeks, saved.changes), joint);
  const exams = session?.groups?.[group] || session?.groups?.[code(group)] || [];
  const iso = upcoming ? nextLessonDate(index, regular, exams, requested) : requested;
  if (!iso) {
    if (!session) throw new Error("Session unavailable");
    return "Для " + code(group) + " в опубликованном расписании больше нет занятий.";
  }
  const selected = new Date(iso);
  const day = days[selected.getUTCDay()];
  const week = weekAt(index, selected);
  const lessons = regular.filter(item => String(item.week) === week?.[0] && item.day === day.toUpperCase());
  lessons.push(...exams.filter(item => item.date === iso));
  if (!session && !lessons.length) throw new Error("Session unavailable");
  if (automatic && !lessons.some(item => item.type !== "Инфо")) return "";

  const time = item => (item.time || "").replaceAll(".", ":").replace(/\s*[-–—]\s*/g, "–");
  const start = item => time(item).split("–")[0].padStart(5, "0");
  lessons.sort((a, b) => start(a).localeCompare(start(b)));
  const blocks = lessons.map(item => [
    [item.type !== "Инфо" && time(item), item.is_substitute && "Замена", item.type !== "Пара" && item.type].filter(Boolean).join(" · "),
    [item.subject, item.subgroup && !item.subject?.endsWith(item.subgroup) && item.subgroup].filter(Boolean).join(" · "),
    [item.teacher, item.room].filter(Boolean).join(" · "),
    item.joint_groups?.length && "👥 Совместно с " + item.joint_groups.map(code).join(", ")
  ].filter(Boolean).join("\n"));
  if (!blocks.length) blocks.push("Занятий нет.");
  if (!session) blocks.push("Расписание сессии временно недоступно.");
  const label = iso !== requested ? "Ближайшие занятия\n" : "";
  return [label + "📅 " + code(group) + " · " + day + ", " + iso.split("-").reverse().join("."), ...new Set(blocks)].join("\n\n");
}

async function homework(env, read, group, date) {
  // Academic weeks end on Saturday in the catalog. Sunday belongs to the preceding week.
  if (!date.getUTCDay()) date.setUTCDate(date.getUTCDate() - 1);
  const week = weekAt(await read("data/index.json"), date);
  if (!week) return "На эту неделю в расписании нет учебных пар.";
  const data = await readHomework(env, "hw:" + group.trim().toLowerCase() + ":" + week[0]);
  const entries = [];
  for (const [key, value] of Object.entries(data || {})) {
    if (!value?.text) continue;
    const [day, pair, ...subject] = key.split("_");
    const number = days.findIndex(label => label.toUpperCase() === day);
    entries.push({
      order: (number || 7) * 100 + Number(pair),
      text: (days[number] || day) + ", " + pair + " пара · " + subject.join(" ") + "\n" + value.text
    });
  }
  entries.sort((a, b) => a.order - b.order);
  const title = "📝 ДЗ · " + code(group) + " · " + week[1].label;
  return title + "\n\n" + (entries.map(entry => entry.text).join("\n\n") || "Заданий пока нет.");
}

async function send(env, chatId, thread, text) {
  while (text) {
    let end = text.length;
    if (end > 4000) {
      end = text.lastIndexOf("\n\n", 4000);
      if (end < 1) end = 4000;
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    const result = await tgCall(env.TG_TOKEN, "sendMessage", {
      chat_id: chatId, message_thread_id: thread, text: text.slice(0, end),
      link_preview_options: { is_disabled: true }
    });
    if (!result.ok) return result;
    text = text.slice(end).trimStart();
  }
  return { ok: true };
}

function groupCommand(message, env) {
  const match = message.text?.trim().match(/^\/(start|help|schedule|tomorrow|homework|setgroup|stop)(?:@(\w+))?(?:\s+(.+))?$/i);
  if (!match || (match[2] && match[2].toLowerCase() !== (env.TG_BOT_USERNAME || "mcu_schedulebot").toLowerCase())) return null;
  return { name: match[1].toLowerCase(), args: (match[3] || "").trim() };
}

async function isChatAdmin(env, message) {
  if (message.sender_chat) return message.sender_chat.id === message.chat.id;
  const response = await tgCall(env.TG_TOKEN, "getChatAdministrators", { chat_id: message.chat.id });
  if (!response.ok) throw new Error("Cannot verify chat admin");
  return response.body.result.some(member => member.user.id === message.from?.id);
}

function save(kv, id, config) {
  const json = JSON.stringify(config);
  return kv.put(prefix + id, json, { metadata: config });
}

export async function handleGroup(message, env, maintenance = null) {
  const id = message.chat.id;
  const thread = message.is_topic_message ? message.message_thread_id : undefined;
  const reply = text => send(env, id, thread, text);
  const kv = env.STATS_KV;
  const botId = Number(env.TG_TOKEN.split(":")[0]);
  if (message.left_chat_member?.id === botId) return kv.delete(prefix + id);
  if (message.migrate_to_chat_id) {
    const old = await kv.get(prefix + id, "json");
    if (old) {
      await save(kv, message.migrate_to_chat_id, old);
      await kv.delete(prefix + id);
    }
    return;
  }
  const joined = message.new_chat_members?.some(user => user.id === botId);
  const cmd = groupCommand(message, env);
  if (!cmd && !joined) return;
  const read = catalog(env);
  let outsideTopic = false;
  try {
    const config = await kv.get(prefix + id, "json");
    // An absent thread denotes General, including older group subscriptions.
    outsideTopic = Boolean(config && config.thread !== thread);
    if (outsideTopic && (cmd?.name !== "setgroup" || maintenance)) return;
    if (maintenance) return reply("🛠 " + (maintenance.message || "Идут технические работы."));
    if (joined || cmd.name === "start" || cmd.name === "help") return reply(help);
    if (cmd.name === "setgroup" || cmd.name === "stop") {
      if (!await isChatAdmin(env, message)) {
        if (outsideTopic) return;
        return reply("Настроить рассылку может только администратор чата.");
      }
      if (cmd.name === "stop") {
        if (!config) return reply("Рассылка ещё не настроена. " + setup);
        if (config.time) await save(kv, id, { ...config, time: null });
        return reply("Рассылка отключена. Команды /schedule и /homework доступны.");
      }
      const match = cmd.args.match(/^(.+?)\s+(\d{1,2}:\d{2})$/);
      const time = match ? match[2].padStart(5, "0") : config?.time || "07:30";
      if (!/^([01]\d|2[0-3]):(00|15|30|45)$/.test(time)) return reply(setup);
      const group = Object.keys((await read("data/index.json")).groups)
        .find(name => code(name) === code(match ? match[1] : cmd.args));
      if (!group) return reply("Проверьте название группы. " + setup);
      await save(kv, id, { group, time, thread });
      const location = thread || message.chat.is_forum ? " Команды и рассылка работают только в этой теме." : "";
      return reply("✅ " + code(group) + " · Расписание в дни занятий в " + time + " МСК." + location + "\n/schedule — сегодня\n/schedule 21.12 — на дату\n/tomorrow — следующий день с парами\n/homework — ДЗ на неделю\n/stop — отключить рассылку");
    }
    if (!config) return reply(setup);
    if (cmd.name === "homework") {
      const next = /^(next|следующая)$/i.test(cmd.args);
      return reply(await homework(env, read, config.group, moscow(Date.now(), next ? 7 : 0)));
    }
    const upcoming = cmd.name === "tomorrow" || /^(tomorrow|завтра)$/i.test(cmd.args);
    let date = moscow(Date.now(), upcoming ? 1 : 0);
    if (!upcoming && cmd.args) {
      date = parseDate(cmd.args, date);
      if (!date) return reply("Проверьте дату. Например, /schedule 21.12 или /schedule 21.12.2026.");
    }
    return reply(await schedule(read, config.group, date, { upcoming }));
  } catch {
    if (outsideTopic) return;
    return reply("Не удалось получить данные. Попробуйте ещё раз через несколько минут.");
  }
}

export async function dailySchedules(env, timestamp) {
  const kv = env.STATS_KV;
  const date = moscow(timestamp);
  const iso = date.toISOString().slice(0, 10);
  const now = date.getUTCHours() * 60 + date.getUTCMinutes();
  const read = catalog(env);
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    for (const { name, metadata } of page.keys) {
      if (!metadata?.time) continue;
      const [hours, minutes] = metadata.time.split(":").map(Number);
      const delay = now - hours * 60 - minutes;
      if (delay < 0 || delay >= 60) continue;
      const id = name.slice(prefix.length);
      const marker = "tg:sent:" + iso + ":" + id;
      try {
        if (await kv.get(marker)) continue;
        const text = await schedule(read, metadata.group, date, { automatic: true });
        if (!text) continue;
        const result = await send(env, id, metadata.thread, text);
        if (result.ok) await kv.put(marker, "1", { expirationTtl: 86400 });
        else if (result.status === 403 || result.body?.description === "Bad Request: chat not found") await kv.delete(name);
        else console.error("Group delivery failed", result.status);
      } catch {
        console.error("Group schedule unavailable");
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}
