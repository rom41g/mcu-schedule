import { activeChanges, groupLessons, sameLesson, times, weekdays } from "./schedule-tools.mjs";

const types = ["Практика", "Лекция", "Лабораторная", "Консультация", "Отработка", "Пара"];

// One serialized revision for all editors. This object is only reachable via
// its Worker binding. Student requests can read the snapshot, never write it.
export class LessonChanges {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const mutation = request.method === "POST" ? await request.json() : null;
    return this.state.blockConcurrencyWhile(async () => {
      const storage = this.state.storage;
      const revision = (await storage.get("revision")) || 0;
      if (mutation && revision !== mutation.revision) {
        return Response.json({ error: "Расписание уже изменилось. Обновите список и повторите." }, { status: 409 });
      }
      if (mutation) {
        await storage.transaction(async txn => {
          if (mutation.undo) await txn.delete("edit:" + mutation.undo);
          else await txn.put("edit:" + mutation.change.id, mutation.change);
          await txn.put("revision", revision + 1);
        });
      }
      const records = await storage.list({ prefix: "edit:" });
      return Response.json({ revision: revision + Number(Boolean(mutation)), changes: [...records.values()] });
    });
  }
}

function store(env) {
  return env.LESSON_CHANGES.get(env.LESSON_CHANGES.idFromName("schedule"));
}

export async function snapshot(env) {
  if (!env.LESSON_CHANGES) return { revision: 0, changes: [] };
  const response = await store(env).fetch("https://internal/lessons");
  if (!response.ok) throw new Error("Schedule unavailable");
  return response.json();
}

async function source(env, path) {
  const response = await fetch(new URL("data/" + path, env.PUBLIC_APP_URL || "https://www.mcu-schedule.ru/"), {
    cf: { cacheEverything: true, cacheTtl: 60 }
  });
  if (!response.ok) throw new Error("Schedule unavailable");
  return response.json();
}

function invalid(error, status = 400) {
  return Response.json({ error }, { status });
}

export async function editorRequest(request, env) {
  if (!env.ADMIN_SECRET_KEY || request.headers.get("x-admin-key") !== env.ADMIN_SECRET_KEY) {
    return invalid("Доступ запрещён", 403);
  }
  const url = new URL(request.url);
  if (!["GET", "POST"].includes(request.method)) return invalid("Метод недоступен", 405);
  const input = request.method === "POST" ? await request.json().catch(() => null) : {};
  if (!input || typeof input !== "object") return invalid("Некорректный запрос");
  const group = request.method === "POST" ? input.group : url.searchParams.get("group");
  if (!group && request.method === "GET") {
    const [index, subjects] = await Promise.all([source(env, "index.json"), source(env, "subjects.json")]);
    return Response.json({
      groups: Object.keys(index.groups), teachers: Object.keys(index.teachers),
      weeks: index.weeks, types, times, weekdays, subjects
    });
  }
  const [index, saved] = await Promise.all([source(env, "index.json"), snapshot(env)]);
  if (typeof group !== "string" || !Object.hasOwn(index.groups, group)) return invalid("Выберите группу из списка");
  const base = await source(env, "groups/" + encodeURIComponent(index.groups[group]));
  const view = state => {
    const changes = activeChanges(index.weeks, state.changes).filter(c => c.group === group);
    return Response.json({
      group, revision: state.revision, lessons: groupLessons(group, base, changes), changes
    }, { headers: { "Cache-Control": "no-store" } });
  };
  if (request.method === "GET") return view(saved);

  const { date, action, lesson, revision } = input;
  if (revision !== saved.revision) return invalid("Обновите список, другой администратор уже внёс изменения.", 409);
  const week = Object.entries(index.weeks).find(([, range]) => date >= range.start && date <= range.end);
  if (typeof date !== "string" || !week || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    return invalid("Выберите учебный день в текущем семестре");
  }
  const day = weekdays[new Date(date).getUTCDay() - 1];
  if (!day) return invalid("Выберите день с понедельника по субботу");
  const mutation = { revision };
  if (action === "undo") {
    const change = saved.changes.find(c => c.id === input.id && c.date === date && c.group === group);
    if (!change) return invalid("Правка не найдена", 404);
    mutation.undo = change.id;
  } else {
    if (!lesson || !["add", "remove"].includes(action)) return invalid("Выберите пару");
    const number = Number(week[0]);
    let record;
    if (action === "remove") {
      record = base.find(item => item.week === number && item.day === day && sameLesson(item, lesson));
      if (!record) return invalid("Пара уже изменилась. Обновите список.", 409);
    } else {
      const { pair, type, subject, teacher = "", room = "", subgroup = "" } = lesson;
      if (!Number.isInteger(pair) || !times[pair - 1] || !types.includes(type)) return invalid("Проверьте номер и вид пары");
      if (![subject, teacher, room, subgroup].every(s => typeof s === "string" && s.length <= 300 && !/[\x00-\x1f<>]/.test(s)) ||
          !subject.trim() || room.length > 80 || subgroup.length > 80) return invalid("Проверьте название, аудиторию и подгруппу");
      if (teacher && !Object.hasOwn(index.teachers, teacher)) return invalid("Выберите преподавателя из списка");
      record = {
        week: number, date_range: week[1].label, day, pair, time: times[pair - 1], type,
        subject: subject.trim(), teacher, room: room.trim(), subgroup: subgroup.trim(), is_parallel: !!subgroup.trim()
      };
      if (base.some(item => sameLesson(item, record))) return invalid("Такая пара уже есть в исходном расписании. Если она отменена, нажмите «Вернуть».");
    }
    if (saved.changes.some(c => c.date === date && c.group === group && sameLesson(c.lesson, record))) {
      return invalid("Эта правка уже сохранена");
    }
    mutation.change = { id: crypto.randomUUID(), action, group, date, lesson: record };
  }
  const response = await store(env).fetch("https://internal/lessons", { method: "POST", body: JSON.stringify(mutation) });
  return response.ok ? view(await response.json()) : response;
}
