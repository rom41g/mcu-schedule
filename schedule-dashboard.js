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
#lessonEditor .slot {margin:12px 0;padding:10px 12px;border:1px solid var(--border);border-radius:16px;transition:background .15s}
#lessonEditor .slot.over {outline:2px dashed var(--red);background:var(--track)}
#lessonEditor .slot .toolbar {margin:0}
#lessonEditor .grip {cursor:grab;font-size:14px;letter-spacing:.1px;padding:8px 0}
#lessonEditor .grip span {color:var(--sub);margin-right:8px}
#lessonEditor .slot select {width:auto;max-width:100%;height:34px;font-size:13px}
#lessonEditor .slot .entry {margin:6px 0 0;overflow-wrap:anywhere}
#lessonEditor .scope {display:flex;align-items:center;gap:7px;cursor:pointer}
#lessonEditor .scope input {width:16px;height:16px;accent-color:var(--red)}
#lessonEditor .suggestions button {padding:9px 12px;border:1px solid transparent}
#lessonEditor .suggestions button:hover,#lessonEditor .suggestions button:focus-visible {border-color:var(--red)}
#lessonEditor .nav {display:flex;gap:6px;align-items:center}
#lessonEditor .nav input {flex:1}
#lessonEditor .entry .hint {margin-top:4px}
#lessonEditor .entry strong {font-size:12px;color:var(--sub)}
  @media(max-width:520px){#lessonEditor .fields {grid-template-columns:minmax(0,1fr)} #lessonEditor .entry {flex-wrap:wrap}}
</style>
<details class="card" id="lessonEditor">
  <summary>Редактор расписания</summary>
  <div class="toolbar"><span class="hint">Изменения действуют только на выбранную дату. Перенос в режиме преподавателя затрагивает все его группы в выбранных парах.</span>
  <button type="button" class="btn-action" id="lessonReload">Обновить</button></div>
  <fieldset id="lessonControls" disabled>
    <div class="fields">
    <label class="wide">Расписание<select class="filter-input" id="editMode">
      <option value="group">По группе</option><option value="teacher">По преподавателю</option>
    </select></label>
    <label id="teacherPicker" hidden>Преподаватель<input type="search" class="filter-input" list="editTeachers" autocomplete="off" id="editInstructor" placeholder="Начните вводить фамилию"></label>
      <label id="groupPicker">Группа<input class="filter-input" type="search" id="editGroup" placeholder="Например, ПОЕ-252" list="editGroups" autocomplete="off"></label>
      <datalist id="editGroups"></datalist>
    <datalist id="editTeachers"></datalist>
    <div><label for="editDate">Дата</label><div class="nav" style="margin-top:6px">
      <button class="btn-action" type="button" id="dayBack" aria-label="Предыдущий день">←</button>
      <input class="filter-input" id="editDate" type="date">
      <button class="btn-action" type="button" id="dayForward" aria-label="Следующий день">→</button>
    </div></div>
    </div>
    <div id="lessonDay"></div>
    <form id="newLesson" hidden>
    <div class="toolbar"><strong>Добавить пару</strong>
      <label class="scope"><input id="allSubjects" type="checkbox">Искать по всему институту</label>
    </div>
      <div class="fields">
      <label id="targetGroupLabel" class="wide" hidden>Группа для новой пары<input id="targetGroup" class="filter-input" type="search" list="editGroups" autocomplete="off" placeholder="Выберите группу"></label>
        <label class="wide">Дисциплина<input id="editSubject" class="filter-input" type="search" placeholder="Введите название или его часть" maxlength="300" required autocomplete="off"></label>
        <div class="suggestions wide" id="editSuggestions" hidden></div>
        <label id="editDatesLabel" class="wide" hidden>Найти занятие в семестре<select class="filter-input" id="editDates"></select></label>
        <label>Пара и время<select class="filter-input" id="editPair"></select></label>
        <label>Вид занятия<select class="filter-input" id="editType"></select></label>
        <label id="teacherField" class="wide">Преподаватель<input class="filter-input" id="editTeacher" list="editTeachers" placeholder="Начните вводить фамилию" autocomplete="off"></label>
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
  const mode = el('editMode'), instructor = el('editInstructor'), targetGroup = el('targetGroup');
  const byTeacher = () => mode.value === 'teacher';
  const scopeName = () => selected.instructor || selected.group;
  function status(text, error = false) {
    el('lessonStatus').textContent = text;
    el('lessonStatus').style.color = error ? 'var(--red)' : 'var(--text)';
  }
  async function api(query = '', body) {
    const res = await fetch('/admin/lessons' + query, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: body && JSON.stringify(body)
    });
    if (res.status === 403) throw Error('Войдите заново через /admin в личном чате с ботом.');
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
  function resolveGroup(value = group.value) {
    const key = normalize(value);
    return catalog.groups.find(name => normalize(name) === key || normalize(name.split(' _')[0]) === key);
  }
  async function init() {
    controls.disabled = true;
    el('lessonReload').disabled = true;
    status('Загружаю список групп…');
    try {
      catalog = await api();
      options(el('editGroups'), catalog.groups.sort((a,b) => a.localeCompare(b, 'ru')));
      options(el('editTeachers'), catalog.teachers.sort((a,b) => a.replace(/^.*?\.\s+/,'').localeCompare(b.replace(/^.*?\.\s+/,''),'ru')));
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
      instructor.value = localStorage.getItem('editorInstructor') || '';
      mode.value = localStorage.getItem('editorMode') === 'teacher' ? 'teacher' : 'group';
      controls.disabled = false;
      await loadGroup();
    } catch (e) { status('Не удалось открыть редактор. ' + e.message, true); }
    finally { el('lessonReload').disabled = false; }
  }
  async function loadGroup() {
    const request = ++loading;
    const isTeacher = byTeacher();
    el('groupPicker').hidden = isTeacher;
    el('teacherPicker').hidden = !isTeacher;
    el('targetGroupLabel').hidden = !isTeacher;
    el('teacherField').hidden = isTeacher;
    targetGroup.required = isTeacher;
    const name = isTeacher ? catalog.teachers.find(n => n === instructor.value.trim()) : resolveGroup();
    selected = null;
    dayList.replaceChildren();
    form.hidden = true;
    form.reset();
    suggestions.hidden = true;
    el('editDatesLabel').hidden = true;
    if (!name) return status(isTeacher ? 'Выберите преподавателя из списка.' : 'Выберите группу из списка.');
    status('Загружаю пары…');
    try {
      const result = await api((isTeacher ? '?instructor=' : '?group=') + encodeURIComponent(name));
      if (request !== loading) return;
      selected = result;
      localStorage.setItem(isTeacher ? 'editorInstructor' : 'editorGroup', name);
      localStorage.setItem('editorMode', mode.value);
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
  function row(item, change, parent = dayList) {
    const removed = change?.action === 'remove';
    const entry = document.createElement('div');
    entry.className = 'entry' + (removed ? ' cancelled' : '');
    const info = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = removed ? item.pair + ' пара · ' + item.time + ' · Отменена' :
      [item.type, change?.moved ? 'Перенесена' : change ? 'Добавлена вручную' : ''].filter(Boolean).join(' · ');
    const title = document.createElement(removed ? 's' : 'span');
    title.textContent = item.subject;
    const description = document.createElement('div');
    description.className = 'hint';
    description.textContent = [byTeacher() ? item.group : item.teacher,item.room,item.subgroup].filter(Boolean).join(' · ');
    info.append(label, document.createElement('br'), title, description);
    const action = removed ? 'Вернуть' : 'Убрать';
    entry.append(info, button(action, () => {
      if (!confirm(action + ' «' + item.subject + '»?\n' + item.group + ' · ' + date.value + ' · ' + item.time)) return;
      save({group:item.group, ...(change ? {action:'undo',id:change.id} : {action:'remove',lesson:item})});
    }));
    parent.append(entry);
  }
  let dragged = null, lastMove = null;
  function move(from, to) {
    if (controls.disabled || !from || from === to) return;
    const occupied = today.some(l => l.pair === to);
    const question = occupied ? 'Поменять местами пары ' + from + ' и ' + to + '?' :
      'Перенести пару ' + from + ' на ' + to + ' (' + catalog.times[to-1] + ')?';
    const details = today.filter(l => l.pair === from || l.pair === to)
      .map(l => l.pair + ' → ' + (l.pair === from ? to : from) + ' · ' + (byTeacher() ? l.group + ' · ' : '') + l.subject + (l.subgroup ? ' · ' + l.subgroup : ''));
    if (byTeacher()) {
      const collisions = new Set();
      for (const l of today.filter(l => l.pair === from || l.pair === to)) {
        const dest = l.pair === from ? to : from;
        if (selected.occupied.some(o => o.group === l.group && o.week === l.week && o.day === l.day && o.pair === dest))
          collisions.add(l.group + ' · ' + dest + ' пара');
      }
      if (collisions.size) details.push('У группы уже есть занятия с другим преподавателем. Проверьте подгруппы.', ...collisions);
    }
    if (confirm(question + '\n' + scopeName() + ' · ' + date.value + '\n\n' + details.join('\n')))
      save({action:'move', from, to});
  }
  function slot(number) {
    const box = document.createElement('section');
    box.className = 'slot';
    const bar = document.createElement('div');
    bar.className = 'toolbar';
    const grip = document.createElement('strong');
    grip.className = 'grip';
    grip.draggable = true;
    grip.title = 'Перетащите на другую пару для обмена';
    grip.append(Object.assign(document.createElement('span'), {textContent:'⠿'}), number + ' пара · ' + catalog.times[number-1]);
    grip.ondragstart = e => {
      dragged = number;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(number));
    };
    grip.ondragend = () => {
      dragged = null;
      dayList.querySelectorAll('.over').forEach(node => node.classList.remove('over'));
    };
    box.ondragover = e => {
      if (!dragged || dragged === number) return;
      e.preventDefault();
      box.classList.add('over');
    };
    box.ondragleave = e => { if (!box.contains(e.relatedTarget)) box.classList.remove('over'); };
    box.ondrop = e => {
      e.preventDefault();
      box.classList.remove('over');
      move(dragged, number);
    };
    const target = document.createElement('select');
    target.className = 'filter-input';
    target.setAttribute('aria-label','Переместить пару ' + number);
    target.add(new Option('Переместить…', ''));
    catalog.times.forEach((time,i) => {
      if (i+1 === number) return;
      const occupied = today.some(l => l.pair === i+1);
      target.add(new Option((occupied ? 'Обмен с ' : 'На ') + (i+1) + ' пар' + (occupied ? 'ой' : 'у') + ' · ' + time, i+1));
    });
    target.onchange = () => {
      const to = Number(target.value);
      target.value = '';
      if (to) move(number, to);
    };
    bar.append(grip, target);
    box.append(bar);
    dayList.append(box);
    return box;
  }
  function shiftDay(direction) {
    let d = new Date(date.value || date.min);
    do { d.setUTCDate(d.getUTCDate()+direction); } while (!d.getUTCDay());
    const next = d.toISOString().slice(0,10);
    if (next >= date.min && next <= date.max) { date.value = next; renderDay(); }
  }
  el('dayBack').onclick = () => shiftDay(-1);
  el('dayForward').onclick = () => shiftDay(1);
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
    const header = document.createElement('div');
    header.className = 'toolbar';
    header.append(heading);
    if (lastMove && lastMove.revision === selected.revision && lastMove.date === date.value && lastMove.group === scopeName()) {
      header.append(button('Отменить перенос', () => move(lastMove.to, lastMove.from)));
    }
    dayList.append(header);
    if (today.length) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = 'Перетащите заголовок пары на другую или выберите «Переместить». Подгруппы перемещаются вместе.';
      dayList.append(hint);
    }
    const slots = new Map();
    for (const item of today) {
      if (!slots.has(item.pair)) slots.set(item.pair, slot(item.pair));
      const added = changes.find(c => c.group === item.group && c.action === 'add' && ['pair','teacher','subject','room','subgroup','type'].every(k => c.lesson[k] === item[k]));
      row(item, added, slots.get(item.pair));
    }
    for (const c of changes.filter(c => c.action === 'remove')) {
      const moved = c.moved && today.some(l => l.group === c.group && ['teacher','subject','room','subgroup','type'].every(k => c.lesson[k] === l[k]));
      if (!moved) row({...c.lesson,group:c.group},c);
    }
    form.hidden = false;
    overlap();
  }
  function overlap() {
    el('lessonOverlap').textContent = today.some(l => l.pair === Number(pair.value)) ? 'В это время уже есть занятие. Проверьте подгруппу.' : '';
  }
  function showDates() {
    const dates = el('editDates');
    dates.replaceChildren(new Option('Выберите дату и пару', ''));
    const matches = selected.lessons.filter(l => normalize(l.subject) === normalize(subject.value));
    matches.sort((a,b) => a.week-b.week || catalog.weekdays.indexOf(a.day)-catalog.weekdays.indexOf(b.day) || a.pair-b.pair);
    for (const l of matches) {
      const start = catalog.weeks[l.week]?.start;
      if (!start) continue;
      const day = new Date(start);
      day.setUTCDate(day.getUTCDate() + catalog.weekdays.indexOf(l.day));
      const iso = day.toISOString().slice(0,10);
      const text = [iso.split('-').reverse().join('.'), l.pair + ' пара', byTeacher() ? l.group : l.teacher, l.subgroup].filter(Boolean).join(' · ');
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
  const allSubjects = el('allSubjects');
  function search() {
    el('editDatesLabel').hidden = true;
    suggestions.replaceChildren();
    if (!selected) return;
    const words = subject.value.trim().split(/\s+/).map(normalize);
    const titles = new Map();
    function include(value) {
      const title = value.trim().replace(/\s+/g,' ');
      const key = normalize(title);
      if (key && !titles.has(key) && words.every(w => key.includes(w))) titles.set(key, title);
    }
    selected.lessons.forEach(l => { if (l.type !== 'Инфо') include(l.subject); });
    if (allSubjects.checked) catalog.subjects.forEach(include);
    const query = normalize(subject.value);
    const rank = s => normalize(s) === query ? 0 : normalize(s).startsWith(query) ? 1 : 2;
    const sorted = [...titles.values()].sort((a,b) => rank(a)-rank(b) || a.localeCompare(b,'ru',{numeric:true}));
    for (const title of sorted) {
      suggestions.append(button(title, () => {
        subject.value = title;
        suggestions.hidden = true;
        showDates();
        pair.focus();
      }));
    }
    if (!sorted.length) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = allSubjects.checked ? 'Можно ввести новое название вручную.' :
        'У группы нет такой дисциплины. Включите поиск по институту или введите название вручную.';
      suggestions.append(hint);
    }
    suggestions.hidden = false;
  }
  allSubjects.onchange = search;
  document.addEventListener('click', e => {
    if (e.target !== subject && !e.target.closest('#editSuggestions,.scope')) suggestions.hidden = true;
  });
  async function save(change) {
    controls.disabled = true;
    el('lessonReload').disabled = true;
    status('Сохраняю…');
    try {
      selected = await api('', {group:selected.group,instructor:selected.instructor,date:date.value,revision:selected.revision,...change});
      lastMove = change.action === 'move' ? { ...change, revision:selected.revision, date:date.value, group:scopeName() } : null;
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
    const name = byTeacher() ? resolveGroup(targetGroup.value) : selected.group;
    if (!name) return status('Выберите группу из списка.', true);
    save({action:'add',group:name,lesson:{subject:subject.value,teacher:selected.instructor || teacher.value.trim(),pair:Number(pair.value),room:room.value,subgroup:subgroup.value,type:kind.value}});
  };
  subject.oninput = subject.onfocus = search;
  subject.onkeydown = e => {
    if (e.key === 'Escape') suggestions.hidden = true;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!suggestions.hidden && suggestions.querySelector('button')) suggestions.firstElementChild?.click();
      else pair.focus();
    }
  };
  pair.onchange = overlap;
  date.onchange = renderDay;
  group.oninput = loadGroup;
  instructor.oninput = mode.onchange = loadGroup;
  el('lessonReload').onclick = () => catalog ? loadGroup() : init();
  el('lessonEditor').ontoggle = () => { if (el('lessonEditor').open && !catalog) init(); };
})();
`;
