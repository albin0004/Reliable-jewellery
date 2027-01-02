(() => {
  'use strict';

  const STORAGE_KEY = 'tidy1';
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_NAME_LENGTH = 45;
  const MAX_TEAM_SIZE = 200;
  const MAX_LEAVE_ENTRIES = 2000;
  const MAX_WEEK_INDEX = 516;
  const MIN_MONTH = '2027-01';
  const MAX_MONTH = '2036-12';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const ICON_PATHS = [
    'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    'M3 5h18v16H3zM3 10h18M7 3v4M17 3v4',
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0M17 5a4 4 0 0 1 0 7M18 15q4 1 4 6',
    'M4 21V11h3v10zM11 21V3h3v18zM18 21V7h3v14z',
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
    'M15 6l-6 6 6 6',
    'M9 6l6 6-6 6',
    'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M8 12l3 3 5-6',
    'M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6M21 13a9 9 0 0 1-16 5l-2-3m0 6v-6h6',
    'M5 12h.1M12 12h.1M19 12h.1',
    'M6 6l12 12M18 6L6 18'
  ];

  const AVATAR_PALETTE = [
    ['#e1edeb', '#23645d'],
    ['#e4eef5', '#375974'],
    ['#e6ebf7', '#495b88'],
    ['#f6ebdc', '#845b30'],
    ['#f3e7eb', '#875265']
  ];

  const NAV_LABELS = ['This week', 'Schedule', 'Leave', 'Tally', 'Settings'];
  const AREA_DISPLAY_ORDER = [3, 2, 1, 0];

  function isValidIsoDate(s) {
    if (typeof s !== 'string' || !ISO_DATE_RE.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function cleanText(v, maxLen = MAX_NAME_LENGTH) {
    if (typeof v !== 'string') return '';
    return v.trim().slice(0, maxLen);
  }

  function validateDb(raw) {
    const defaults = seed();
    if (!isPlainObject(raw)) return defaults;

    let areas = defaults.areas.slice();
    if (Array.isArray(raw.areas) && raw.areas.length === 4) {
      const cleanedAreas = raw.areas.map(a => cleanText(a, MAX_NAME_LENGTH));
      if (cleanedAreas.every(a => a.length > 0)) {
        areas = cleanedAreas;
      }
    }

    const team = [];
    if (Array.isArray(raw.team) && raw.team.length > 0 && raw.team.length <= MAX_TEAM_SIZE) {
      for (const entry of raw.team) {
        if (!isPlainObject(entry)) return defaults;
        const memberName = cleanText(entry.name, MAX_NAME_LENGTH);
        const start = typeof entry.start === 'string' && isValidIsoDate(entry.start) ? entry.start : first;
        if (!memberName) return defaults;
        const cleanMember = { name: memberName, start };
        if (entry.stop !== undefined && entry.stop !== null && entry.stop !== '') {
          if (typeof entry.stop === 'string' && isValidIsoDate(entry.stop) && entry.stop >= start) {
            cleanMember.stop = entry.stop;
          }
        }
        team.push(cleanMember);
      }
    }
    if (team.length === 0) return defaults;

    const leaveList = [];
    if (Array.isArray(raw.leave)) {
      const limit = Math.min(raw.leave.length, MAX_LEAVE_ENTRIES);
      for (let idx = 0; idx < limit; idx++) {
        const entry = raw.leave[idx];
        if (!isPlainObject(entry)) continue;
        const i = entry.i;
        const start = entry.start;
        const end = entry.end === undefined || entry.end === null ? '' : entry.end;
        if (!Number.isInteger(i) || i < 0 || i >= team.length) continue;
        if (!isValidIsoDate(start) || start < first) continue;
        if (end !== '' && (!isValidIsoDate(end) || end < start)) continue;
        leaveList.push({ i, start, end });
      }
    }

    return { team, areas, leave: leaveList };
  }

  function loadDb() {
    try {
      const rawText = localStorage.getItem(STORAGE_KEY);
      if (!rawText) return seed();
      const parsed = JSON.parse(rawText);
      return validateDb(parsed);
    } catch {
      return seed();
    }
  }

  function getTodayIst() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
  }

  const today = getTodayIst();
  const now = Math.max(0, Math.min(MAX_WEEK_INDEX, Math.ceil((new Date(today) - new Date(first)) / day / 7)));
  let w = now;
  let page = 0;
  let month = date(now).slice(0, 7);
  if (month < MIN_MONTH) month = MIN_MONTH;
  if (month > MAX_MONTH) month = MAX_MONTH;

  let db = loadDb();
  const dialog = document.querySelector('dialog');
  const main = document.querySelector('main');
  const nav = document.querySelector('nav');
  const addLeaveBtn = document.getElementById('addLeaveBtn');

  function fmt(d, style = 'medium') {
    const dt = new Date(d);
    if (!Number.isFinite(dt.getTime())) return '';
    if (style === 'short') return dt.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    if (style === 'month') return dt.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
    if (style === 'long') return dt.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return dt.toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
  }

  function appendChildSafe(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const item of child) appendChildSafe(parent, item);
      return;
    }
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
      return;
    }
    parent.appendChild(child);
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (isPlainObject(attrs)) {
      for (const [key, val] of Object.entries(attrs)) {
        if (val === undefined || val === null || val === false) continue;
        if (key === 'className') node.className = String(val);
        else if (key === 'textContent') node.textContent = String(val);
        else if (key === 'id') node.id = String(val);
        else if (key === 'role') node.setAttribute('role', String(val));
        else if (key === 'aria-label') node.setAttribute('aria-label', String(val));
        else if (key === 'title') node.title = String(val);
        else if (key === 'type') node.type = String(val);
        else if (key === 'name') node.name = String(val);
        else if (key === 'value') node.value = String(val);
        else if (key === 'min') node.min = String(val);
        else if (key === 'step') node.step = String(val);
        else if (key === 'maxLength') node.maxLength = Number(val);
        else if (key === 'required') node.required = Boolean(val);
        else if (key === 'disabled') node.disabled = Boolean(val);
        else if (key === 'hidden') node.hidden = Boolean(val);
        else if (key === 'selected') node.selected = Boolean(val);
        else if (key === 'onClick' && typeof val === 'function') node.addEventListener('click', val);
        else if (key === 'onChange' && typeof val === 'function') node.addEventListener('change', val);
      }
    }
    for (const child of children) appendChildSafe(node, child);
    return node;
  }

  function makeIcon(i) {
    const idx = Number.isInteger(i) && i >= 0 && i < ICON_PATHS.length ? i : 0;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', idx === 9 ? '3.5' : '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICON_PATHS[idx]);
    svg.appendChild(path);
    return svg;
  }

  function makeArt(a) {
    const idx = Number.isInteger(a) && a >= 0 && a < 4 ? a : 0;
    const wrap = el('div', { className: 'mini' });
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(art(idx), 'image/svg+xml');
      if (doc && doc.documentElement && doc.documentElement.tagName.toLowerCase() === 'svg') {
        wrap.appendChild(document.importNode(doc.documentElement, true));
        return wrap;
      }
    } catch {
      // Fallback to empty decorative container
    }
    wrap.appendChild(el('span', { 'aria-hidden': 'true' }));
    return wrap;
  }

  function makeBtn(content, onClick, cls = '', title = '') {
    const attrs = {
      type: 'button',
      className: cls || undefined,
      onClick
    };
    if (title) {
      attrs['aria-label'] = title;
      attrs.title = title;
    }
    return el('button', attrs, content);
  }

  function personName(i) {
    const member = Number.isInteger(i) && i >= 0 && i < db.team.length ? db.team[i] : null;
    return member ? member.name : 'Unknown';
  }

  function makePerson(i) {
    const memberName = personName(i);
    const palette = AVATAR_PALETTE[Math.abs(Number.isInteger(i) ? i : 0) % AVATAR_PALETTE.length];
    const avatar = el('span', { className: 'avatar', textContent: memberName ? memberName[0].toUpperCase() : '?' });
    avatar.style.background = palette[0];
    avatar.style.color = palette[1];
    return el('span', { className: 'person' }, avatar, memberName);
  }

  function leaveStatus(l) {
    if (away(l, today)) return 'On leave';
    return l.start > today ? 'Upcoming' : 'Ended';
  }

  function makeDots(j, k) {
    return makeBtn(makeIcon(9), () => options(j.i, k, j.a), 'icon', 'Duty options for ' + personName(j.i));
  }

  function makeExtra(j) {
    return j.extra ? el('span', { className: 'extra', textContent: 'Make-up' }) : null;
  }

  function go(p) {
    page = p;
    w = now;
    month = date(now).slice(0, 7);
    if (month < MIN_MONTH) month = MIN_MONTH;
    if (month > MAX_MONTH) month = MAX_MONTH;
    render();
    scrollTo(0, 0);
  }

  function step(n) {
    if (page === 0) {
      w = Math.max(0, Math.min(MAX_WEEK_INDEX, w + n));
    } else {
      const next = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
      if (next >= MIN_MONTH && next <= MAX_MONTH) {
        month = next;
      }
    }
    render();
  }

  function makeArrows() {
    const children = [];
    const showPrev = page ? (w !== -1 && month > MIN_MONTH) : w > 0;
    const showNext = page ? month < MAX_MONTH : w < MAX_WEEK_INDEX;
    if (showPrev) children.push(makeBtn(makeIcon(5), () => step(-1), 'square', 'Previous'));
    if (showNext) children.push(makeBtn(makeIcon(6), () => step(1), 'square', 'Next'));
    return el('div', { className: 'flex' }, children);
  }

  function makeHeading(title, sub = '', side = null) {
    return el(
      'div',
      { className: 'row head' },
      el('div', null, el('h1', { textContent: title }), el('p', null, sub)),
      side
    );
  }

  function makeWarning(weeks, k) {
    const jobs = weeks[k];
    if (!jobs || jobs.length >= 4) return null;
    return el(
      'div',
      {
        className: 'alert notice',
        textContent: 'Only ' + jobs.length + ' assignments fit the availability and area rules. Unfilled areas need cover.'
      }
    );
  }

  function makeExceptions(weeks, k) {
    if (date(k) > today || !weeks[k]) return [];
    return weeks[k].absences.map(i =>
      el(
        'div',
        { className: 'exception flex' },
        el('strong', { textContent: personName(i) }),
        el('span', { textContent: 'Uncompleted · On leave' }),
        makeBtn('Manage leave', () => go(2), 'link')
      )
    );
  }

  function makeLeaveRow(l) {
    const st = leaveStatus(l);
    const controls = [el('span', { className: 'tag' + (st === 'On leave' ? ' alert' : ''), textContent: st })];
    if (page) {
      if (st === 'On leave') controls.push(makeBtn('Returned', () => returned(l.n)));
      controls.push(makeBtn('Edit', () => leave(l.n), 'link'));
      controls.push(makeBtn('Cancel', () => cancelLeave(l.n), 'link danger'));
    }
    return el(
      'div',
      { className: 'entry row' },
      el('div', null, makePerson(l.i), el('small', { textContent: fmt(l.start) + ' – ' + (l.end ? fmt(l.end) : 'Open-ended') })),
      el('div', { className: 'flex wrap' }, controls)
    );
  }

  function render() {
    nav.replaceChildren(
      ...NAV_LABELS.map((label, i) => makeBtn([makeIcon(i), label], () => go(i), page === i ? 'selected' : ''))
    );

    const last = page === 1
      ? Math.ceil((new Date(month + '-01') - new Date(first)) / day / 7) + 5
      : w + 4;
    const weeks = schedule(db, last).weeks;
    const leaves = db.leave.map((l, n) => ({ i: l.i, start: l.start, end: l.end, n })).sort((a, b) => a.start.localeCompare(b.start));
    const current = leaves.filter(l => leaveStatus(l) !== 'Ended');

    if (page === 0) {
      const jobs = weeks[w] || [];
      const cards = AREA_DISPLAY_ORDER.map(a => {
        const j = jobs.find(x => x.a === a);
        return el(
          'section',
          { className: 'card box' },
          el(
            'div',
            { className: 'row' },
            el('div', { className: 'flex' }, makeArt(a), el('small', { textContent: 'Area ' + (a + 1) })),
            j ? makeDots(j, w) : null
          ),
          el('h3', { textContent: db.areas[a] }),
          j ? el('div', { className: 'flex assigned' }, makePerson(j.i), makeExtra(j)) : el('p', { textContent: 'Unassigned' })
        );
      });

      const headerRow = el(
        'tr',
        null,
        el('th', { textContent: 'Date' }),
        ...AREA_DISPLAY_ORDER.map(a => el('th', { textContent: db.areas[a] }))
      );

      const bodyRows = [1, 2, 3, 4]
        .filter(n => w + n < weeks.length)
        .map(n => {
          const targetW = w + n;
          return el(
            'tr',
            null,
            el('td', null, makeBtn(fmt(date(targetW), 'short'), () => {
              w = targetW;
              render();
              scrollTo(0, 0);
            }, 'link')),
            ...AREA_DISPLAY_ORDER.map(a => {
              const j = weeks[targetW].find(x => x.a === a);
              return j ? el('td', null, personName(j.i), makeExtra(j)) : el('td', { textContent: 'Unfilled' });
            })
          );
        });

      const nextMonthTarget = date(Math.min(MAX_WEEK_INDEX, w + 1)).slice(0, 7);
      const upcomingSection = el(
        'section',
        { className: 'box' },
        el(
          'div',
          { className: 'row pad' },
          el('h2', { textContent: 'Upcoming Saturdays' }),
          makeBtn('View schedule', () => {
            page = 1;
            month = nextMonthTarget > MAX_MONTH ? MAX_MONTH : nextMonthTarget;
            render();
          }, 'link')
        ),
        el('div', { className: 'scroll' }, el('table', null, el('thead', null, headerRow), el('tbody', null, bodyRows)))
      );

      const leaveSection = el(
        'section',
        { className: 'box' },
        el('div', { className: 'row pad' }, el('h2', { textContent: 'Team leave' }), makeBtn('Manage', () => go(2), 'link')),
        current.length ? current.slice(0, 3).map(makeLeaveRow) : el('div', { className: 'entry', textContent: 'No upcoming leave' })
      );

      main.replaceChildren(
        makeHeading(
          w === now ? 'This week' : 'Week ' + (w + 1),
          el('span', { className: 'flex dates' }, makeIcon(1), fmt(date(w), 'long') + ' ', el('span', { className: 'count', textContent: 'Week ' + (w + 1) })),
          el('div', { className: 'flex wrap' }, w !== now ? makeBtn('This week', () => go(0)) : null, makeArrows())
        ),
        ...[makeWarning(weeks, w)].filter(Boolean),
        el('div', { className: 'cards' }, cards),
        ...makeExceptions(weeks, w),
        el('div', { className: 'bottom' }, upcomingSection, leaveSection),
        el('p', { className: 'note flex' }, makeIcon(8), ' Area rotation active · No consecutive repeats')
      );
      return;
    }

    if (page === 1) {
      const monthBoxes = [];
      weeks.forEach((jobs, k) => {
        if (!date(k).startsWith(month)) return;
        const jobRows = jobs
          .slice()
          .sort((a, b) => b.a - a.a)
          .map(j =>
            el(
              'div',
              { className: 'job' },
              el('div', null, makePerson(j.i), makeExtra(j)),
              el('span', { className: 'area', textContent: db.areas[j.a] }),
              el('div', { className: 'flex' }, makeDots(j, k))
            )
          );
        monthBoxes.push(
          el(
            'section',
            { className: 'box' },
            el(
              'div',
              { className: 'row pad' },
              el('h2', { textContent: fmt(date(k), 'long') }),
              makeBtn('Week ' + (k + 1), () => {
                page = 0;
                w = k;
                render();
                scrollTo(0, 0);
              }, 'link')
            ),
            makeWarning(weeks, k),
            jobRows,
            makeExceptions(weeks, k)
          )
        );
      });

      main.replaceChildren(
        makeHeading('Schedule', 'Saturday duties by month'),
        el('div', { className: 'row head' }, el('h2', { textContent: fmt(month + '-01', 'month') }), el('div', { className: 'flex' }, makeBtn('This month', () => go(1)), makeArrows())),
        el('div', { className: 'stack' }, monthBoxes)
      );
      return;
    }

    if (page === 2) {
      const allLeaves = [...current, ...leaves.filter(l => leaveStatus(l) === 'Ended')];
      main.replaceChildren(
        makeHeading('Leave', 'Leave includes the end date. Open-ended leave continues until you record a return.'),
        el('div', { className: 'box' }, allLeaves.length ? allLeaves.map(makeLeaveRow) : el('div', { className: 'pad', textContent: 'No leave recorded' }))
      );
      return;
    }

    if (page === 3) {
      const cut = Math.floor((new Date(today) - new Date(first)) / day / 7);
      const stats = schedule(db, cut).stats;
      const rows = stats.map((s, i) => {
        const owe = s.miss - s.paid;
        const ahead = (s.completed || 0) - s.base;
        const statusText = owe ? 'Owes ' + owe : ahead > 0 ? 'Ahead by ' + ahead : 'Balanced';
        return el(
          'tr',
          null,
          el('td', null, makePerson(i), db.team[i].stop ? ' (removed)' : ''),
          el('td', { textContent: String(s.completed || 0) }),
          el('td', { textContent: String(s.miss) }),
          el('td', { textContent: String(s.paid) }),
          el('td', { textContent: String(owe) }),
          el('td', null, el('span', { className: 'tag' + (owe ? ' alert' : ''), textContent: statusText }))
        );
      });
      const table = el(
        'table',
        null,
        el(
          'tr',
          null,
          ...['Employee', 'Completed', 'Missed', 'Make-ups done', 'Still owed', 'Balance'].map(h => el('th', { textContent: h }))
        ),
        rows
      );
      main.replaceChildren(
        makeHeading('Duty tally', 'From January 2, 2027 through ' + fmt(today)),
        el('div', { className: 'box scroll' }, table),
        el('p', {
          className: 'note',
          textContent: 'Extended leave uses the full roster without leave. Sick days use that Saturday’s planned team. Completed duties include make-ups. Duties count automatically on their scheduled Saturday (India time). Ahead means more completed turns than the full roster would assign.'
        })
      );
      return;
    }

    if (page === 4) {
      const employeesBox = el(
        'section',
        { className: 'box' },
        el('div', { className: 'row pad' }, el('h2', { textContent: 'Employees' }), makeBtn('＋ Add employee', () => editName(-1), 'link')),
        db.team.map((p, i) => (!p.stop ? el('div', { className: 'entry row' }, makePerson(i), makeBtn('Edit', () => editName(i), 'link')) : null))
      );

      const areasBox = el(
        'section',
        { className: 'box' },
        el('div', { className: 'row pad' }, el('h2', { textContent: 'Cleaning areas' }), el('span', { className: 'tag' }, makeIcon(8), ' Rotation active')),
        db.areas.map((a, i) =>
          el(
            'div',
            { className: 'entry row' },
            el('div', null, el('small', { textContent: 'Area ' + (i + 1) }), el('h3', { textContent: a })),
            makeBtn('Edit', () => editName(i, true), 'link')
          )
        )
      );

      main.replaceChildren(
        makeHeading('Settings', 'Roster changes apply from this week. Renaming updates labels everywhere.'),
        el('div', { className: 'stack settings' }, employeesBox, areasBox),
        el('p', { className: 'note', textContent: 'Changes are saved in this browser on this device.' })
      );
    }
  }

  function modal(title, bodyNodes, onSave, label = 'Save') {
    const errEl = el('p', { id: 'error', className: 'danger', role: 'alert' });
    const form = el('form', null, bodyNodes, errEl, onSave ? el('button', { type: 'submit', className: 'wide primary push', textContent: label }) : null);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (typeof onSave === 'function') onSave(form);
    });
    dialog.replaceChildren(
      el('div', { className: 'row' }, el('h2', { textContent: title }), makeBtn(makeIcon(10), () => dialog.close(), 'icon', 'Close')),
      form
    );
    if (!dialog.open) dialog.showModal();
  }

  function fail(msg) {
    const errEl = dialog.open ? dialog.querySelector('#error') : null;
    if (errEl) errEl.textContent = msg;
    else modal('Unable to save', el('p', { textContent: msg }));
  }

  function save(change) {
    const next = structuredClone(db);
    change(next);
    delete next.done;
    const validated = validateDb(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(validated));
    } catch {
      return fail('Browser storage unavailable. Enable storage and try again.');
    }
    db = validated;
    dialog.close();
    render();
  }

  function options(i, k, a) {
    if (!Number.isInteger(i) || i < 0 || i >= db.team.length) return;
    if (!Number.isInteger(a) || a < 0 || a >= db.areas.length) return;
    const d = date(k);
    modal(personName(i), [
      el('p', { textContent: fmt(d, 'long') }),
      el('p', { textContent: db.areas[a] }),
      makeBtn('Mark unavailable this Saturday', () => single(i, k), 'wide push'),
      makeBtn('Add longer leave', () => leave(-1, i, d), 'wide push')
    ]);
  }

  function single(i, k) {
    if (!Number.isInteger(i) || i < 0 || i >= db.team.length) return;
    if (!Number.isInteger(k) || k < 0 || k > MAX_WEEK_INDEX) return;
    const d = date(k);
    if (db.leave.some(x => x.i === i && x.start <= d && (!x.end || x.end >= d))) {
      return fail('Dates overlap an existing leave.');
    }
    save(b => b.leave.push({ i, start: d, end: d }));
  }

  function typeChange(form) {
    const typeField = form.elements.namedItem('type');
    const endField = form.elements.namedItem('end');
    const startField = form.elements.namedItem('start');
    const untilLabel = form.querySelector('#until');
    const fixed = typeField && typeField.value === 'fixed';
    if (untilLabel) untilLabel.hidden = !fixed;
    if (endField) {
      endField.required = fixed;
      endField.disabled = !fixed;
    }
    if (startField) {
      startField.step = typeField && typeField.value === 'single' ? '7' : '1';
    }
  }

  function leave(n = -1, id = 0, d = date(now)) {
    const existing = n >= 0 && n < db.leave.length ? db.leave[n] : null;
    const l = existing || { i: id, start: isValidIsoDate(d) && d >= first ? d : first, end: '' };
    const isSingle = Boolean(l.end && l.end === l.start && new Date(l.start + 'T00:00:00Z').getUTCDay() === 6);

    const empSelect = el(
      'select',
      { name: 'i' },
      db.team.map((p, idx) => (!p.stop || idx === l.i ? el('option', { value: String(idx), selected: idx === l.i, textContent: p.name }) : null))
    );

    const typeSelect = el(
      'select',
      { name: 'type', onChange: e => typeChange(e.target.form) },
      el('option', { value: 'open', selected: !l.end, textContent: 'Open-ended' }),
      el('option', { value: 'fixed', selected: Boolean(l.end && !isSingle), textContent: 'Fixed dates' }),
      el('option', { value: 'single', selected: isSingle, textContent: 'One Saturday / sick leave' })
    );

    const startInput = el('input', { type: 'date', min: first, name: 'start', required: true, value: l.start });
    const endInput = el('input', { type: 'date', name: 'end', value: l.end });
    const untilLabel = el('label', { id: 'until' }, 'Last day away', endInput);

    modal(
      n < 0 ? 'Add leave' : 'Edit leave',
      [
        el('label', null, 'Employee', empSelect),
        el('label', null, 'Leave type', typeSelect),
        el('label', null, 'Start date', startInput),
        untilLabel,
        el('small', { textContent: 'Assignments update automatically.' })
      ],
      form => {
        const i = Number(form.elements.namedItem('i').value);
        const type = form.elements.namedItem('type').value;
        const start = form.elements.namedItem('start').value;
        const rawEnd = form.elements.namedItem('end').value;

        if (!Number.isInteger(i) || i < 0 || i >= db.team.length) return fail('Choose a valid employee.');
        if (type !== 'open' && type !== 'fixed' && type !== 'single') return fail('Choose a valid leave type.');
        if (!isValidIsoDate(start) || start < first) return fail('Choose a valid start date.');

        const end = type === 'single' ? start : type === 'open' ? '' : rawEnd;
        if (type === 'single' && new Date(start + 'T00:00:00Z').getUTCDay() !== 6) return fail('Choose a Saturday.');
        if (type === 'fixed' && !isValidIsoDate(end)) return fail('Choose a valid end date.');
        if (end && end < start) return fail('End date must be on or after the start.');
        if (db.leave.some((x, j) => j !== n && i === x.i && (!end || x.start <= end) && (!x.end || x.end >= start))) {
          return fail('Dates overlap an existing leave.');
        }

        save(b => {
          const targetIdx = n >= 0 && n < b.leave.length ? n : b.leave.length;
          b.leave[targetIdx] = { i, start, end };
        });
      },
      'Save leave'
    );

    const form = dialog.querySelector('form');
    if (form) typeChange(form);
  }

  function returned(n) {
    if (!Number.isInteger(n) || n < 0 || n >= db.leave.length) return;
    const l = db.leave[n];
    const backInput = el('input', { type: 'date', name: 'back', min: l.start, value: today >= l.start ? today : l.start, required: true });
    modal(
      'Mark returned',
      [
        el('label', null, 'First day back for ' + personName(l.i), backInput),
        el('small', { textContent: 'They can be assigned from this date.' })
      ],
      form => {
        const back = form.elements.namedItem('back').value;
        if (!isValidIsoDate(back) || back < l.start) return fail('Choose a valid return date.');
        if (l.end && back > add(l.end, 1)) return fail('Edit leave to extend the dates.');
        save(b => {
          if (back === l.start) b.leave.splice(n, 1);
          else b.leave[n].end = add(back, -1);
        });
      },
      'Confirm return'
    );
  }

  function cancelLeave(n) {
    if (!Number.isInteger(n) || n < 0 || n >= db.leave.length) return;
    modal(
      'Cancel leave?',
      el('p', { textContent: 'Remove this leave for ' + personName(db.leave[n].i) + ' and recalculate assignments?' }),
      () => save(b => b.leave.splice(n, 1)),
      'Cancel leave'
    );
  }

  function editName(i, area = false) {
    if (area && (!Number.isInteger(i) || i < 0 || i >= db.areas.length)) return;
    if (!area && (!Number.isInteger(i) || i < -1 || i >= db.team.length)) return;
    const currentValue = area ? db.areas[i] : i < 0 ? '' : personName(i);
    const input = el('input', { required: true, name: 'value', maxLength: MAX_NAME_LENGTH, value: currentValue });
    const body = [el('label', null, 'Name', input)];
    if (!area && i >= 0) {
      body.push(makeBtn('Remove employee', () => removePerson(i), 'danger link'));
    }
    modal(
      area ? 'Edit area' : i < 0 ? 'Add employee' : 'Edit employee',
      body,
      form => {
        const v = String(form.elements.namedItem('value').value || '').trim();
        if (!v) return fail('Enter a name.');
        if (v.length > MAX_NAME_LENGTH) return fail('Name must be ' + MAX_NAME_LENGTH + ' characters or fewer.');
        const existingNames = area ? db.areas : db.team.map(p => (p.stop ? '' : p.name));
        if (existingNames.some((x, j) => j !== i && x.toLowerCase() === v.toLowerCase())) {
          return fail('That name is already in use.');
        }
        save(b => {
          if (area) b.areas[i] = v;
          else if (i < 0) b.team.push({ name: v, start: date(now) });
          else b.team[i].name = v;
        });
      }
    );
  }

  function removePerson(i) {
    if (!Number.isInteger(i) || i < 0 || i >= db.team.length) return;
    modal(
      'Remove ' + personName(i) + '?',
      el('p', { textContent: 'Past records are kept. Future assignments will be recalculated.' }),
      () => save(b => {
        const cutoff = date(now);
        b.team[i].stop = cutoff;
        b.leave = b.leave.filter(l => l.i !== i || l.start < cutoff);
        for (const l of b.leave) {
          if (l.i === i && away(l, cutoff)) l.end = add(cutoff, -1);
        }
      }),
      'Remove employee'
    );
  }

  if (addLeaveBtn) {
    addLeaveBtn.addEventListener('click', () => leave());
  }

  render();
  window.addEventListener('storage', e => {
    if (e.key === STORAGE_KEY) location.reload();
  });
  setInterval(() => {
    if (today !== getTodayIst()) location.reload();
  }, 60000);
})();
