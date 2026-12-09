// Widgy → JavaScript → Async + без main().
const target = { type: "group", name: "ПОЕ-252" };

(async () => {
  const site = "https://www.mcu-schedule.ru/";
  const timeZone = "Europe/Moscow";
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  const weekday = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "long" })
    .format(now).toUpperCase();
  const monday = new Date(today + "T12:00:00Z");
  const dayIndex = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - dayIndex);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setUTCDate(day.getUTCDate() + index);
    return day.toISOString().slice(5, 10).split("-").reverse().join(".");
  });
  const isTeacher = target.type === "teacher";

  async function getJson(path) {
    const response = await fetch(site + path);
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }

  function teacherName(name) {
    return name.replace(/\s*\((?:замена|зам\.?)\)/gi, "").trim();
  }

  function groupCode(name) {
    return name.trim().replace(/\s+_.*_$/, "").toUpperCase();
  }

  function getSessionLessons(session, name) {
    if (!session?.groups) return [];
    if (!isTeacher) return session.groups[groupCode(name)] || [];
    const initials = name.match(/([А-ЯЁа-яё-]+)\s+([А-ЯЁ])\.\s*(?:([А-ЯЁ])\.)?/);
    if (!initials) return [];
    const [, surname, first, middle = "[А-ЯЁ]"] = initials;
    const fullName = new RegExp(
      "(?:^|\\s)" + surname + "\\s+(?:" + first + "[а-яё-]+\\s+" +
      middle + "[а-яё-]+|" + first + "\\.\\s*" + middle + "\\.)", "i"
    );
    return Object.entries(session.groups).flatMap(([group, entries]) =>
      entries.filter(item => item.date === today && fullName.test(item.teacher || ""))
        .map(item => ({ ...item, group }))
    );
  }

  let flags = "~d" + dayIndex + "~";
  function display(rows, status) {
    // Widgy interpolates this variable into text-layer scripts.
    const escaped = encodeURIComponent(JSON.stringify({ days, rows, flags, status }));
    sendToWidgy(escaped);
  }

  const formatTime = time => (time || "").replaceAll(".", ":").replace(/\s*[-–—]\s*/g, "–");
  const startTime = time => {
    const [hour, minute] = formatTime(time).split(/[–:]/);
    return Number(hour) * 60 + Number(minute || 0);
  };

  try {
    const sessionRequest = getJson("session.json").catch(() => null);
    const index = await getJson("data/index.json");
    const directory = isTeacher ? "teachers" : "groups";
    const files = index[directory];
    const normalize = isTeacher ? name => teacherName(name).toUpperCase() : groupCode;
    const keys = Object.keys(files).filter(name => normalize(name) === normalize(target.name));
    if (!keys.length) {
      display([], "Группа или преподаватель не найдены");
      return;
    }

    const week = Object.entries(index.weeks).find(([, dates]) => dates.start <= today && today <= dates.end);
    const [regularLists, session] = await Promise.all([
      week ? Promise.all(keys.map(key => getJson("data/" + directory + "/" + encodeURIComponent(files[key])))) : [],
      sessionRequest
    ]);
    const lessons = [
      ...regularLists.flat().filter(item => String(item.week) === week?.[0] && item.day === weekday),
      ...getSessionLessons(session, keys[0]).filter(item => item.date === today)
    ].sort((a, b) => startTime(a.time) - startTime(b.time));

    const seen = new Set();
    const rows = [];
    for (const item of lessons) {
      const row = {
        time: item.pair ? item.pair + " пара • " + item.time : formatTime(item.time),
        subject: item.subject || "Занятие",
        type: item.type || "",
        subgroup: item.subgroup || "",
        substitute: item.is_substitute ? "Замена" : "",
        parallel: Boolean(item.is_parallel),
        details: isTeacher && item.group ? "👥 Группа: " + item.group : item.teacher || "",
        room: item.room || ""
      };
      const key = JSON.stringify(row);
      if (seen.has(key)) continue;
      seen.add(key);
      const n = rows.length;
      flags += "~r" + n + "~";
      if (row.parallel) flags += "~p" + n + "~";
      if (row.type) flags += "~t" + n + "~";
      if (row.subgroup) flags += "~g" + n + "~";
      if (row.substitute) flags += "~s" + n + "~";
      rows.push(row);
    }

    const notices = [];
    if (!rows.length) notices.push(session ? "Сегодня занятий нет" : "Расписание сессии недоступно");
    if (rows.length > 4) notices.push("Ещё " + (rows.length - 4) + " · в расписании");
    if (!session && rows.length) notices.push("Сессия недоступна");
    display(rows.slice(0, 4), notices.join(" · "));
  } catch {
    display([], "Расписание недоступно");
  }
})();
