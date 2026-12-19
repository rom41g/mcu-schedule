export const scheduleDashboard = String.raw`
<style>
  #lessonEditor summary {cursor:pointer;font-size:16px;font-weight:800}
  #lessonEditor summary::marker {color:var(--red)}
  #lessonEditor .hint {color:var(--sub);font-size:12px;line-height:1.55}
  #lessonEditor fieldset {border:0;min-width:0}
  #lessonEditor .fields {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;margin:14px 0}
  #lessonEditor label {display:grid;gap:6px;min-width:0;color:var(--sub);font-size:12px;font-weight:650}
  #lessonEditor .filter-input {font-size:14px;min-width:0;margin:0;height:40px}
  #lessonEditor .wide {grid-column:1/-1}
  #lessonEditor .entry {display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;margin:8px 0;border-radius:12px;background:var(--inspector-bg);border-left:3px solid var(--red);font-size:13px;overflow-wrap:anywhere;line-height:1.5}
  #lessonEditor .entry button {flex-shrink:0;background:var(--card)}
  #lessonEditor .cancelled {border-color:var(--sub);color:var(--sub)}
  #lessonEditor .toolbar {display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap}
  #lessonEditor .primary {background:var(--red);color:white;border:0;padding:11px 16px}
  #lessonEditor button:disabled {opacity:.55;cursor:wait}
  #lessonEditor .suggestions {display:grid;max-height:210px;overflow:auto;gap:4px}
  #lessonEditor .suggestions button {text-align:left;white-space:normal;line-height:1.45;overflow-wrap:anywhere}
  #lessonEditor [hidden]{display:none}
  #lessonEditor form {border-top:1px solid var(--border);margin-top:14px}
  #lessonEditor #lessonStatus {margin-top:9px;font-size:13px;line-height:1.5}
  @media(max-width:520px){#lessonEditor .fields {grid-template-columns:minmax(0,1fr)} #lessonEditor .entry {flex-wrap:wrap}}
</style>
<details class="card" id="lessonEditor">
  <summary>Редактор расписания</summary>
  <div class="toolbar"><span class="hint">Изменения действуют только для выбранной группы на указанную дату.</span>
  <button type="button" class="btn-action" id="lessonReload">Обновить</button></div>
  <fieldset id="lessonControls" disabled>
    <div class="fields">
      <label>Группа<input class="filter-input" type="search" id="editGroup" placeholder="Например, ПОЕ-252" list="editGroups" autocomplete="off"></label>
      <datalist id="editGroups"></datalist>
      <label>Дата<input class="filter-input" id="editDate" type="date"></label>
    </div>
    <div id="lessonDay"></div>
    <form id="newLesson" hidden>
      <div class="fields">
        <label class="wide">Дисциплина<input id="editSubject" class="filter-input" type="search" placeholder="Введите название или его часть" maxlength="300" required autocomplete="off"></label>
        <div class="suggestions wide" id="editSuggestions" hidden></div>
        <label id="editDatesLabel" class="wide" hidden>Найти занятие в семестре<select class="filter-input" id="editDates"></select></label>
        <label>Пара и время<select class="filter-input" id="editPair"></select></label>
        <label>Вид занятия<select class="filter-input" id="editType"></select></label>
        <label class="wide">Преподаватель<input class="filter-input" id="editTeacher" list="editTeachers" placeholder="Начните вводить фамилию" autocomplete="off"></label>
        <datalist id="editTeachers"></datalist>
        <label>Аудитория<input class="filter-input" id="editRoom" maxlength="80" placeholder="Например, ауд 434"></label>
        <label>Подгруппа<input class="filter-input" id="editSubgroup" maxlength="80" placeholder="Вся группа"></label>
      </div>
      <div class="toolbar"><span class="hint" id="lessonOverlap"></span><button class="btn-action primary">Добавить пару</button></div>
    </form>
  </fieldset>
  <div id="lessonStatus" role="status" aria-live="polite"></div>
</details>`;

export const scheduleScript = String.raw`
(() => {
  const el = id => document.getElementById(id);
  const controls = el('lessonControls'), group = el('editGroup'), date = el('editDate');
  const form = el('newLesson'), subject = el('editSubject'), suggestions = el('editSuggestions');
  const pair = el('editPair'), kind = el('editType'), teacher = el('editTeacher');
  const room = el('editRoom'), subgroup = el('editSubgroup'), dayList = el('lessonDay');
  let catalog, selected, loading = 0, today = [];
  function status(text, error = false) {
    el('lessonStatus').textContent = text;
    el('lessonStatus').style.color = error ? 'var(--red)' : 'var(--text)';
  }
  async function api(query = '', body) {
    const res = await fetch('/admin/lessons' + query, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: {'x-admin-key': ADMIN_KEY, 'Content-Type': 'application/json'},
      body: body && JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Ошибка сохранения');
    return data;
  }
  function options(target, values) {
    target.replaceChildren(...values.map(value => new Option(value, value)));
  }
  function normalize(value) {
    return value.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9]/g, '');
  }
  function resolveGroup() {
    const key = normalize(group.value);
    return catalog.groups.find(name => normalize(name) === key || normalize(name.split(' _')[0]) === key);
  }
  async function init() {
    controls.disabled = true;
    el('lessonReload').disabled = true;
    status('Загружаю список групп…');
    try {
      catalog = await api();
      options(el('editGroups'), catalog.groups.sort((a,b) => a.localeCompare(b, 'ru')));
      options(el('editTeachers'), catalog.teachers);
      options(kind, catalog.types);
      pair.replaceChildren(...catalog.times.map((time,i) => new Option((i+1) + ' пара · ' + time, i+1)));
      const weeks = Object.values(catalog.weeks).filter(w => w.start && w.end).sort((a,b) => a.start.localeCompare(b.start));
      date.min = weeks[0].start;
      date.max = weeks.at(-1).end;
      let now = new Date(Date.now()+10800000);
      if (now.getUTCDay() === 0) now.setUTCDate(now.getUTCDate()+1);
      const iso = now.toISOString().slice(0,10);
      date.value = iso < date.min ? date.min : iso > date.max ? date.max : iso;
      group.value = localStorage.getItem('editorGroup') || '';
      controls.disabled = false;
      await loadGroup();
    } catch (e) { status('Не удалось открыть редактор. ' + e.message, true); }
    finally { el('lessonReload').disabled = false; }
  }
  async function loadGroup() {
    const request = ++loading;
    const name = resolveGroup();
    selected = null;
    dayList.replaceChildren();
    form.hidden = true;
    form.reset();
    suggestions.hidden = true;
    el('editDatesLabel').hidden = true;
    if (!name) return status('Выберите группу из списка.');
    status('Загружаю пары…');
    try {
      const result = await api('?group=' + encodeURIComponent(name));
      if (request !== loading) return;
      selected = result;
      localStorage.setItem('editorGroup', name);
      renderDay();
    } catch (e) { if (request === loading) status(e.message, true); }
  }
  function button(text, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-action';
    btn.textContent = text;
    btn.onclick = onClick;
    return btn;
  }
  function row(item, change) {
    const removed = change?.action === 'remove';
    const entry = document.createElement('div');
    entry.className = 'entry' + (removed ? ' cancelled' : '');
    const info = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = [item.pair + ' пара', item.time, removed ? 'Отменена' : change ? 'Добавлена вручную' : item.type].join(' · ');
    const title = document.createElement(removed ? 's' : 'span');
    title.textContent = item.subject;
    const description = document.createElement('div');
    description.className = 'hint';
    description.textContent = [item.teacher,item.room,item.subgroup].filter(Boolean).join(' · ');
    info.append(label, document.createElement('br'), title, description);
    const action = removed ? 'Вернуть' : 'Убрать';
    entry.append(info, button(action, () => {
      if (!confirm(action + ' «' + item.subject + '»?\n' + selected.group + ' · ' + date.value + ' · ' + item.time)) return;
      save(change ? {action:'undo',id:change.id} : {action:'remove',lesson:item});
    }));
    dayList.append(entry);
  }
  function renderDay() {
    dayList.replaceChildren();
    form.hidden = true;
    if (!selected) return;
    const week = Object.entries(catalog.weeks).find(([,w]) => date.value >= w.start && date.value <= w.end);
    if (!week) return status('Выберите учебный день с понедельника по субботу.', true);
    status('');
    const day = catalog.weekdays[new Date(date.value).getUTCDay()-1];
    const changes = selected.changes.filter(c => c.date === date.value);
    today = selected.lessons.filter(l => String(l.week) === week[0] && l.day === day).sort((a,b) => a.pair-b.pair);
    const heading = document.createElement('strong');
    heading.textContent = new Date(date.value).toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}) + ' · ' + (today.length ? 'Занятий — ' + today.length : 'Занятий нет');
    dayList.append(heading);
    for (const item of today) {
      const added = changes.find(c => c.action === 'add' && ['pair','teacher','subject','room','subgroup','type'].every(k => c.lesson[k] === item[k]));
      row(item, added);
    }
    for (const c of changes.filter(c => c.action === 'remove')) row(c.lesson,c);
    form.hidden = false;
    overlap();
  }
  function overlap() {
    el('lessonOverlap').textContent = today.some(l => l.pair === Number(pair.value)) ? 'В это время уже есть занятие. Проверьте подгруппу.' : '';
  }
  function showDates() {
    const dates = el('editDates');
    dates.replaceChildren(new Option('Выберите дату и пару', ''));
    const matches = selected.lessons.filter(l => l.subject === subject.value);
    matches.sort((a,b) => a.week-b.week || catalog.weekdays.indexOf(a.day)-catalog.weekdays.indexOf(b.day) || a.pair-b.pair);
    for (const l of matches) {
      const start = catalog.weeks[l.week]?.start;
      if (!start) continue;
      const day = new Date(start);
      day.setUTCDate(day.getUTCDate() + catalog.weekdays.indexOf(l.day));
      const iso = day.toISOString().slice(0,10);
      const text = [iso.split('-').reverse().join('.'), l.pair + ' пара', l.teacher, l.subgroup].filter(Boolean).join(' · ');
      dates.add(new Option(text, iso));
    }
    el('editDatesLabel').hidden = dates.options.length < 2;
  }
  el('editDates').onchange = e => {
    if (!e.target.value) return;
    date.value = e.target.value;
    renderDay();
    dayList.scrollIntoView({block:'nearest'});
  };
  function search() {
    el('editDatesLabel').hidden = true;
    suggestions.replaceChildren();
    const words = subject.value.trim().split(/\s+/).map(normalize);
    const matches = text => words.every(w => normalize(text).includes(w));
    const seen = new Set(), own = new Set();
    function suggest(title, lesson) {
      if (seen.has(title) || seen.size >= 12) return;
      seen.add(title);
      suggestions.append(button(title, () => {
        subject.value = lesson.subject;
        teacher.value = lesson.teacher || '';
        room.value = lesson.room || '';
        subgroup.value = lesson.subgroup || '';
        kind.value = lesson.type || 'Практика';
        suggestions.hidden = true;
        showDates();
        pair.focus();
      }));
    }
    for (const l of selected.lessons) {
      if (l.type === 'Инфо' || !matches(l.subject)) continue;
      own.add(l.subject);
      suggest([l.subject,l.teacher,l.subgroup,l.type,l.room].filter(Boolean).join(' · '), l);
    }
    if (subject.value.trim()) {
      for (const s of catalog.subjects) if (!own.has(s) && matches(s)) suggest(s,{subject:s});
    }
    suggestions.hidden = !seen.size;
  }
  async function save(change) {
    controls.disabled = true;
    el('lessonReload').disabled = true;
    status('Сохраняю…');
    try {
      selected = await api('', {group:selected.group,date:date.value,revision:selected.revision,...change});
      if (change.action === 'add') form.reset();
      suggestions.hidden = true;
      showDates();
      renderDay();
      status('Изменения сохранены.');
    } catch (e) { status(e.message, true); }
    finally { controls.disabled = false; el('lessonReload').disabled = false; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    save({action:'add',lesson:{subject:subject.value,teacher:teacher.value.trim(),pair:Number(pair.value),room:room.value,subgroup:subgroup.value,type:kind.value}});
  };
  subject.oninput = subject.onfocus = search;
  subject.onkeydown = e => {
    if (e.key === 'Escape') suggestions.hidden = true;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!suggestions.hidden) suggestions.firstElementChild?.click();
      else pair.focus();
    }
  };
  pair.onchange = overlap;
  date.onchange = renderDay;
  group.oninput = loadGroup;
  el('lessonReload').onclick = () => catalog ? loadGroup() : init();
  el('lessonEditor').ontoggle = () => { if (el('lessonEditor').open && !catalog) init(); };
})();
`;
