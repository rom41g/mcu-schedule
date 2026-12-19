export const weekdays = ["ПОНЕДЕЛЬНИК", "ВТОРНИК", "СРЕДА", "ЧЕТВЕРГ", "ПЯТНИЦА", "СУББОТА"];
export const times = ["09.00-10.20", "10.30-11.50", "12.40-14.00", "14.10-15.30", "15.40-17.00", "17.10-18.30", "18.40-20.00", "20.10-21.30"];

function course(item) {
  const subject = item.subject.toLowerCase()
    .replace(/^[фf]\s*[.\-_]?\s*\d+\s*/i, "")
    .replace(/^(лек|лекция|пр|практ|практика|лаб|семинар)[.\s]+/i, "")
    .replace(/\((лек|лекция|пр|практ|практика|лаб|семинар|порог[^)]*)\)/gi, "")
    .replace(/[^a-zа-яё0-9]/gi, "");
  if (!subject || item.type === "Инфо" || /самостоят|видеолекц|самоподг|каникул/.test(subject)) return "";
  const teacher = (item.teacher || "").toLowerCase().replace(/\((замена|зам\.?)\)/g, "").replace(/\s+/g, "");
  const room = (item.room || "").toLowerCase().replace(/ауд[.\s]*/g, "").trim();
  if (!teacher && !room) return "";
  return subject + (teacher ? "|t:" + teacher : "|r:" + room);
}

function slot(item) {
  return item.week * 100 + weekdays.indexOf(item.day) * 10 + item.pair;
}

// A compact reverse index lets a single group file find its classmates.
// Single-group slots are needed when an administrator adds a second group.
export function buildJointIndex(groups) {
  const names = Object.keys(groups);
  const courses = {};
  names.forEach((name, i) => {
    for (const lesson of groups[name]) {
      const key = course(lesson);
      if (!key) continue;
      const slots = courses[key] ??= {};
      const ids = slots[slot(lesson)] ??= [];
      if (!ids.includes(i)) ids.push(i);
    }
  });
  return { names, courses };
}

export function sameLesson(a, b) {
  return ["week", "day", "pair", "subject", "teacher", "subgroup", "room", "type"]
    .every(field => (a[field] ?? "") === (b[field] ?? ""));
}

export function activeChanges(weeks, changes) {
  return changes.filter(({ date, lesson }) => {
    const range = weeks[lesson.week];
    return range && date >= range.start && date <= range.end;
  });
}

export function groupLessons(group, base, changes, joint) {
  const own = changes.filter(change => change.group === group);
  const lessons = base.filter(item => !own.some(c => c.action === "remove" && sameLesson(c.lesson, item)));
  for (const { action, lesson } of own) {
    if (action === "add" && !lessons.some(item => sameLesson(item, lesson))) lessons.push({ ...lesson });
  }
  if (!joint) return lessons;
  const bySlot = new Map();
  for (const change of changes) {
    const key = slot(change.lesson);
    if (!bySlot.has(key)) bySlot.set(key, []);
    bySlot.get(key).push(change);
  }
  for (const item of lessons) {
    const key = course(item);
    const ids = joint.courses[key]?.[slot(item)] || [];
    const others = new Set(ids.map(i => joint.names[i]));
    for (const change of bySlot.get(slot(item)) || []) {
      if (!key || course(change.lesson) !== key) continue;
      if (change.action === "remove") others.delete(change.group);
      else others.add(change.group);
    }
    others.delete(group);
    item.joint_groups = [...others].sort((a, b) => a.localeCompare(b, "ru"));
    item.all_joint_groups = [group, ...item.joint_groups];
  }
  return lessons;
}

export function teacherLessons(name, base, changes) {
  // The parser merges a shared class into one comma-separated teacher entry.
  const lessons = base.map(item => ({ ...item }));
  for (const { group, lesson, action } of changes) {
    if (lesson.teacher !== name) continue;
    const match = lessons.find(item => slot(item) === slot(lesson) && item.subject === lesson.subject);
    if (!match) {
      if (action === "add") lessons.push({ ...lesson, group });
      continue;
    }
    const names = new Set(match.group.split(/,\s*/));
    if (action === "remove") names.delete(group);
    else names.add(group);
    match.group = [...names].join(", ");
    if (!match.group) lessons.splice(lessons.indexOf(match), 1);
  }
  return lessons;
}

export function applyDatabaseChanges(db, changes) {
  const active = activeChanges(db.weeks, changes);
  const groups = new Set(active.map(c => c.group));
  const teachers = new Set(active.map(c => c.lesson.teacher).filter(Boolean));
  for (const name of groups) {
    if (db.groups[name]) db.groups[name] = groupLessons(name, db.groups[name], active);
  }
  for (const name of teachers) {
    if (db.teachers[name]) db.teachers[name] = teacherLessons(name, db.teachers[name], active);
  }
  return db;
}
