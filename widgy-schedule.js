// Widgy → JavaScript → Async + без main().
const target = { type: "group", name: "ПОЕ-252" };

(async () => {
  const site = "https://www.mcu-schedule.ru/";
  const timeZone = "Europe/Moscow";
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

  function getSessionLessons(session, name, today) {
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

  function display(rows, status) {
    sendToWidgy([...rows, status].filter(Boolean).join("\n"));
  }

  const formatTime = time => (time || "").replaceAll(".", ":").replace(/\s*[-–—]\s*/g, "–");
  const startTime = time => {
    const [hour, minute] = formatTime(time).split(/[–:]/);
    return Number(hour) * 60 + Number(minute || 0);
  };

  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(now);
    const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const today = date.year + "-" + date.month + "-" + date.day;
    const weekday = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "long" })
      .format(now).toUpperCase();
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
      ...getSessionLessons(session, keys[0], today).filter(item => item.date === today)
    ].sort((a, b) => startTime(a.time) - startTime(b.time));

    const seen = new Set();
    const rows = [];
    for (const item of lessons) {
      const row = {
        subject: item.subject || "Занятие",
        type: item.type || "",
        subgroup: item.subgroup || "",
        substitute: item.is_substitute ? "Замена" : "",
        parallel: Boolean(item.is_parallel),
        details: isTeacher && item.group ? "👥 Группа: " + item.group : item.teacher || "",
        room: item.room || ""
      };
      const time = formatTime(item.time);
      const key = JSON.stringify([time, row]);
      if (seen.has(key)) continue;
      seen.add(key);
      const shorten = (value, limit) => value.length > limit ? value.slice(0, limit - 1).trimEnd() + "…" : value;
      const details = [row.room, isTeacher && item.group]
        .filter(Boolean).map(part => shorten(part, 13)).join(" · ");
      const prefix = /^(Экзамен|Зачёт|Консультация)$/.test(row.type) ? row.type + " · " : "";
      const subject = shorten(prefix + row.subject, details ? (isTeacher ? 25 : 32) : 45);
      rows.push([time, subject, details].filter(Boolean).join("  ·  "));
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
