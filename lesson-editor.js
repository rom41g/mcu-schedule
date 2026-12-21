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
          for (const order of mutation.orders || []) await txn.put(order.key, order);
          for (const id of mutation.deletes || []) await txn.delete("edit:" + id);
          for (const change of mutation.inserts || []) await txn.put("edit:" + change.id, change);
          await txn.put("revision", revision + 1);
        });
      }
      const records = await storage.list({ prefix: "edit:" });
      const orders = await storage.list({ prefix: "order:" });
      return Response.json({ revision: revision + Number(Boolean(mutation)), changes: [...records.values()], orders: [...orders.values()] });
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

export async function source(env, path) {
  const response = await fetch(new URL("data/" + path, env.PUBLIC_APP_URL || "https://www.mcu-schedule.ru/"), {
    cf: { cacheEverything: true, cacheTtl: 60 }
  });
  if (!response.ok) throw new Error("Schedule unavailable");
  return response.json();
}

function invalid(error, status = 400) {
  return Response.json({ error }, { status });
}

// Represent a reordered day with ordinary additions/removals for all existing clients.
// The permutation also keeps previously saved homework attached to its original slot.
function swapSlots(input, base, saved, week, day) {
  const { from, to, date, group } = input;
  if (![from, to].every(n => Number.isInteger(n) && n >= 1 && n <= times.length) || from === to) return null;
  const number = Number(week[0]);
  const inSlots = l => (!input.instructor || l.teacher === input.instructor) && l.week === number && l.day === day && [from, to].includes(l.pair);
  const original = base.filter(inSlots);
  const affected = saved.changes.filter(c => c.group === group && c.date === date && inSlots(c.lesson));
  const current = groupLessons(group, original, affected);
  if (!current.length) return null;
  const next = current.map(l => {
    const pair = l.pair === from ? to : from;
    return { ...l, pair, time: times[pair - 1] };
  });
  const key = "order:" + group + ":" + date;
  const previous = saved.orders?.find(o => o.key === key);
  const subjects = { ...previous?.subjects };
  const signature = l => [l.subject,l.subgroup].filter(Boolean).map(s => s.trim().replace(/\s+/g,"_")).join("_");
  for (const name of new Set(current.map(signature))) {
    const pairs = Object.hasOwn(subjects, name) ? [...subjects[name]] : times.map((_, i) => i + 1);
    [pairs[from-1], pairs[to-1]] = [pairs[to-1], pairs[from-1]];
    Object.defineProperty(subjects, name, { value: pairs, enumerable: true, configurable: true });
  }
  const moved = l => (subjects[signature(l)]?.[l.pair-1] ?? l.pair) !== l.pair;
  const inserts = [];
  function record(action, lesson, moved) {
    inserts.push({ id: crypto.randomUUID(), action, group, date, lesson, moved });
  }
  for (const l of original) {
    if (!next.some(n => sameLesson(n, l))) record("remove", l, moved(l));
  }
  for (const l of next) {
    if (!original.some(n => sameLesson(n, l))) record("add", l, moved(l));
  }
  return { order: { key, group, date, week: number, day, subjects }, hasSource: current.some(l => l.pair === from), deletes: affected.map(c => c.id), inserts };
}

export async function editorRequest(request, env, authenticated = false) {
  if (!authenticated) {
    return invalid("Доступ запрещён", 403);
  }
  const url = new URL(request.url);
  if (!["GET", "POST"].includes(request.method)) return invalid("Метод недоступен", 405);
  const input = request.method === "POST" ? await request.json().catch(() => null) : {};
  if (!input || typeof input !== "object") return invalid("Некорректный запрос");
  const group = request.method === "POST" ? input.group : url.searchParams.get("group");
  const instructor = request.method === "POST" ? input.instructor : url.searchParams.get("instructor");
  if (!group && !instructor && request.method === "GET") {
    const [index, subjects] = await Promise.all([source(env, "index.json"), source(env, "subjects.json")]);
    return Response.json({
      groups: Object.keys(index.groups), teachers: Object.keys(index.teachers),
      weeks: index.weeks, types, times, weekdays, subjects
    });
  }
  const [index, saved] = await Promise.all([source(env, "index.json"), snapshot(env)]);
  const names = new Set();
  if (instructor) {
    if (typeof instructor !== "string" || !Object.hasOwn(index.teachers, instructor)) return invalid("Выберите преподавателя из списка");
    const timetable = await source(env, "teachers/" + encodeURIComponent(index.teachers[instructor]));
    for (const item of timetable) for (const name of item.group.split(/,\s*/)) {
      if (Object.hasOwn(index.groups, name)) names.add(name);
    }
    for (const c of activeChanges(index.weeks, saved.changes)) {
      if (c.lesson.teacher === instructor && Object.hasOwn(index.groups, c.group)) names.add(c.group);
    }
  }
  if (!instructor || group || (request.method === "POST" && input.action !== "move")) {
    if (typeof group !== "string" || !Object.hasOwn(index.groups, group)) return invalid("Выберите группу из списка");
    names.add(group);
  }
  const bases = new Map(await Promise.all([...names].map(async name => [
    name, await source(env, "groups/" + encodeURIComponent(index.groups[name]))
  ])));
  const base = bases.get(group);
  const view = state => {
    const matches = l => !instructor || l.teacher === instructor;
    const relevant = activeChanges(index.weeks, state.changes).filter(c => names.has(c.group));
    const changes = relevant.filter(c => matches(c.lesson));
    const occupied = [];
    const lessons = [];
    for (const [name, rows] of bases) {
      for (const item of groupLessons(name, rows, relevant)) {
        if (matches(item)) lessons.push({ ...item, group: name });
        else occupied.push({ group: name, week:item.week, day:item.day, pair:item.pair });
      }
    }
    return Response.json({ group, instructor, revision: state.revision, lessons, changes, occupied }, { headers: { "Cache-Control": "no-store" } });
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
    if (!change || (instructor && change.lesson.teacher !== instructor)) return invalid("Правка не найдена", 404);
    mutation.deletes = [change.id];
  } else if (action === "move") {
    const swaps = [...bases].map(([name, rows]) => swapSlots({ ...input, group:name },rows,saved,week,day)).filter(Boolean);
    if (!swaps.some(s => s.hasSource)) return invalid("Выберите занятие и другой номер пары");
    mutation.orders = swaps.map(s => s.order);
    mutation.inserts = swaps.flatMap(s => s.inserts);
    mutation.deletes = swaps.flatMap(s => s.deletes);
  } else {
    if (!lesson || !["add", "remove"].includes(action)) return invalid("Выберите пару");
    if (instructor && lesson.teacher !== instructor) return invalid("Проверьте преподавателя");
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
    mutation.inserts = [{ id: crypto.randomUUID(), action, group, date, lesson: record }];
  }
  const response = await store(env).fetch("https://internal/lessons", { method: "POST", body: JSON.stringify(mutation) });
  return response.ok ? view(await response.json()) : response;
}
