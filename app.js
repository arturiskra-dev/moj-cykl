(function () {
  'use strict';
  const VERSION = '1.0.2'; // ta sama wartość musi być w sw.js
  const KEY = 'moj-cykl';
  const C = window.Cykl;
  const $ = id => document.getElementById(id);
  const fmt = (n, o) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', ...o }).format(new Date(n * 864e5));
  const short = n => fmt(n, { day: 'numeric', month: 'short' });
  const full = n => fmt(n, { day: 'numeric', month: 'long', year: 'numeric' });
  const days = n => n + (n === 1 ? ' dzień' : ' dni');

  const FLOW = { 1: 'słabe', 2: 'średnie', 3: 'mocne' };
  const SYMPTOM = { brzuch: 'Ból brzucha', glowa: 'Ból głowy', zmeczenie: 'Zmęczenie', nastroj: 'Gorszy nastrój' };

  let now = C.today(), selected = now, readFailed = false, toastTimer, reloading = false, applyUpdate = null;
  let view = ym(now);
  let state = load();

  function ym(n) { const d = new Date(n * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; }

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
      if (raw === null) return C.empty();
      const s = C.parse(JSON.parse(raw), now);
      if (s) return s;
    } catch (e) { /* obsłużone niżej */ }
    readFailed = true;
    // Nieczytelny zapis zostaje odłożony, żeby nowy wpis go nie nadpisał.
    try { if (raw) localStorage.setItem(KEY + '-uszkodzone-' + Date.now(), raw); } catch (e) { /* brak miejsca */ }
    return C.empty();
  }

  function commit(next, message) {
    const before = state;
    try { localStorage.setItem(KEY, JSON.stringify(C.serialize(next))); }
    catch (e) { toast('Nie udało się zapisać. Sprawdź wolne miejsce w telefonie.'); return false; }
    state = next;
    render();
    // Bez komunikatu chowamy stare „Cofnij”, bo cofnęłoby też nowsze zmiany.
    if (message) toast(message, 'Cofnij', () => commit(before)); else hideToast();
    return true;
  }

  function hideToast() {
    clearTimeout(toastTimer);
    $('toast').hidden = true;
    if (applyUpdate) toast('Jest nowa wersja aplikacji.', 'Odśwież', applyUpdate, true);
  }

  function toast(text, label, action, sticky) {
    clearTimeout(toastTimer);
    $('toast-text').textContent = text;
    $('toast-action').hidden = !label;
    $('toast-action').textContent = label || '';
    $('toast-action').onclick = () => { hideToast(); if (action) action(); };
    $('toast').hidden = false;
    if (!sticky) toastTimer = setTimeout(hideToast, 6000);
  }

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  function row(left, leftSmall, right, rightSmall) {
    const r = el('div', undefined, 'row');
    [[left, leftSmall], [right, rightSmall]].forEach(([a, b]) => {
      const box = el('div', a);
      if (b) box.append(el('small', b));
      r.append(box);
    });
    return r;
  }

  function render() {
    const sum = C.summary(state, now);
    renderCount(sum.status);
    renderMonth(sum);
    renderDay(sum);
    renderHistory(sum);
    renderSettings(sum);
  }

  function renderCount(s) {
    const [big, label] = {
      empty: ['–', 'zaznacz początek ostatniego okresu'],
      ongoing: [s.day, 'dzień okresu'],
      wait: [s.days, (s.days === 1 ? 'dzień' : 'dni') + ' do następnej miesiączki'],
      today: ['0', 'miesiączka prognozowana na dziś'],
      late: [s.days, (s.days === 1 ? 'dzień' : 'dni') + ' po prognozowanej dacie'],
      stale: ['–', 'uzupełnij ostatni okres']
    }[s.kind];
    $('count').textContent = big;
    $('count-label').textContent = label;
  }

  function kind(d, sum) {
    const p = C.periodAt(state, d, now);
    if (p) return { cls: 'period', name: 'okres', a: p.start, b: C.shownEnd(state, p, now) };
    if (state.spotting.includes(d)) return { cls: 'spot', name: 'barwienie' };
    const f = sum.forecast.find(x => d >= x.start && d <= x.end);
    return f ? { cls: 'forecast', name: 'prognoza okresu', a: f.start, b: f.end } : null;
  }

  function renderMonth(sum) {
    const first = C.toDay(view.y, view.m, 1), count = C.toDay(view.y, view.m + 1, 1) - first;
    $('month').textContent = fmt(first, { month: 'long', year: 'numeric' });
    const box = $('days');
    const focused = box.contains(document.activeElement);
    box.textContent = '';
    const offset = (new Date(first * 864e5).getUTCDay() + 6) % 7;
    for (let i = 0; i < offset; i++) box.append(el('span'));
    for (let i = 0; i < count; i++) {
      const d = first + i, k = kind(d, sum), b = el('button', i + 1, 'day');
      if (k) {
        b.classList.add(k.cls);
        if (d === k.a) b.classList.add('first');
        if (d === k.b) b.classList.add('last');
      }
      const lvl = k && k.cls === 'period' ? state.flow[d] : 0, sym = state.symptoms[d];
      if (lvl) b.classList.add('f' + lvl);
      if (sym) { b.classList.add('sym'); b.append(el('i')); }
      if (d === now) b.classList.add('today');
      b.setAttribute('aria-pressed', d === selected);
      b.setAttribute('aria-label', fmt(d, { day: 'numeric', month: 'long' }) + (d === now ? ', dziś' : '') + (k ? ', ' + k.name : '')
        + (lvl ? ', krwawienie ' + FLOW[lvl] : '') + (sym ? ', objawy: ' + sym.map(x => SYMPTOM[x].toLowerCase()).join(', ') : ''));
      b.onclick = () => { selected = d; $('day-error').textContent = ''; render(); };
      box.append(b);
      if (focused && d === selected) b.focus({ preventScroll: true });
    }
  }

  function renderDay(sum) {
    const k = kind(selected, sum), future = selected > now;
    $('day-title').textContent = (selected === now ? 'Dziś, ' : '') + fmt(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    const spot = state.spotting.includes(selected);
    $('day-info').textContent = k && k.cls === 'period' ? 'Okres, dzień ' + (selected - k.a + 1)
      : k ? k.name[0].toUpperCase() + k.name.slice(1)
      : future ? 'Przyszłe dni zaznaczysz, gdy nadejdą.' : 'Brak wpisu. Co chcesz zaznaczyć?';
    $('actions').hidden = future;
    $('a-spot').textContent = spot ? 'Usuń barwienie' : 'Barwienie';
    $('a-spot').hidden = !!k && k.cls === 'period';
    const inPeriod = !!k && k.cls === 'period';
    $('a-remove').hidden = !inPeriod;
    $('flow').hidden = !inPeriod;
    $('symptoms').hidden = future;
    document.querySelectorAll('[data-flow]').forEach(b => b.setAttribute('aria-pressed', state.flow[selected] === +b.dataset.flow));
    document.querySelectorAll('[data-symptom]').forEach(b => b.setAttribute('aria-pressed', (state.symptoms[selected] || []).includes(b.dataset.symptom)));
  }

  function renderPatterns() {
    const p = C.patterns(state, now), box = $('patterns');
    box.textContent = '';
    p.items.forEach(x => {
      const parts = [];
      if (x.during) parts.push('w trakcie: ' + x.during + ' z ' + p.periods);
      if (x.before) parts.push('do 7 dni przed: ' + x.before + ' z ' + p.periods);
      box.append(row(SYMPTOM[x.name], parts.join(', ') || 'poza okresem', days(x.days)));
    });
    $('patterns-info').textContent = !p.items.length ? 'Zaznaczaj objawy w kalendarzu, a tutaj zobaczysz, które wracają.'
      : p.periods < 2 ? 'Powtarzalność będzie widać po co najmniej 2 okresach z zapisanymi objawami.'
      : 'Liczby pokazują, w ilu okresach pojawił się objaw, licząc od pierwszego zapisanego.';
  }

  function renderHistory(sum) {
    renderPatterns();
    $('avg-cycle').textContent = sum.avgCycle ? days(sum.avgCycle) : '–';
    $('avg-length').textContent = sum.avgLength ? days(sum.avgLength) : '–';
    const h = $('history'), f = $('forecast');
    h.textContent = ''; f.textContent = '';
    if (!sum.history.length) {
      h.append(el('p', 'Zaznacz w kalendarzu początek okresu, a pojawi się tutaj.', 'muted'));
      f.append(el('p', 'Prognoza pojawi się po pierwszym wpisie.', 'muted'));
      return;
    }
    let year = null;
    [...sum.history].reverse().forEach(p => {
      const y = ym(p.start).y;
      if (y !== year) { h.append(el('div', y, 'row muted')); year = y; }
      const range = short(p.start) + (p.end !== null ? ' – ' + short(p.end) : p.ongoing ? ' – trwa' : ' – brak końca');
      const flow = [3, 2, 1].filter(v => p.flow[v - 1]).map(v => FLOW[v] + ' ' + p.flow[v - 1]).join(', ');
      const spot = [p.spotting ? 'wcześniej barwienie: ' + days(p.spotting) : '', flow ? 'krwawienie (dni): ' + flow : ''].filter(Boolean).join(' · ');
      h.append(row(range, spot, p.length ? days(p.length) : '–',
        p.cycle === null ? 'cykl trwa' : (p.skipped ? 'przerwa ' : 'cykl ') + days(p.cycle)));
    });
    sum.forecast.forEach(x => f.append(row(full(x.start), '', 'za ' + days(x.start - now))));
  }

  function renderSettings(sum) {
    $('s-auto').checked = state.settings.auto;
    $('s-cycle').value = state.settings.cycle;
    $('s-length').value = state.settings.length;
    $('s-info').textContent = 'Prognoza używa teraz: cykl ' + days(sum.cycle) + ', okres ' + days(sum.length) + '.'
      + (state.settings.auto ? ' Wartości powyżej działają, dopóki nie ma średniej z wpisów.' : '');
  }

  function act(fn, message) {
    refreshToday();
    const r = fn(state, selected, now);
    $('day-error').textContent = r.error || '';
    if (!r.error) commit(r.state, typeof message === 'function' ? message(r.state) : message);
  }

  function refreshToday() {
    const t = C.today();
    if (t === now) return;
    if (selected === now) { selected = t; view = ym(t); }
    now = t;
    render();
  }

  function show(name) {
    document.querySelectorAll('nav button').forEach(b => {
      const on = b.dataset.view === name;
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      $('view-' + b.dataset.view).hidden = !on;
    });
    scrollTo(0, 0);
  }

  function move(step) {
    const d = new Date(Date.UTC(view.y, view.m + step, 1));
    view = { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    render();
  }

  function saveSettings() {
    const cycle = Number($('s-cycle').value), length = Number($('s-length').value);
    const error = !C.inRange(cycle, C.MIN_CYCLE, C.MAX_CYCLE) ? 'Długość cyklu musi być od 15 do 60 dni.'
      : !C.inRange(length, 1, C.MAX_LEN) ? 'Długość okresu musi być od 1 do 15 dni.' : '';
    $('s-error').textContent = error;
    if (!error) commit({ ...state, settings: { auto: $('s-auto').checked, cycle, length } }, 'Zapisano ustawienia');
  }

  async function exportBackup() {
    $('backup-error').textContent = '';
    const name = 'moj-cykl-kopia-' + C.toISO(now) + '.json';
    const file = new File([JSON.stringify(C.serialize(state), null, 2)], name, { type: 'application/json' });
    const touch = matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = el('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  async function importBackup() {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    let next = null;
    try { next = C.parse(JSON.parse(await file.text()), now); } catch (e) { /* obsłużone niżej */ }
    $('backup-error').textContent = next ? '' : 'To nie jest poprawna kopia z aplikacji Mój cykl.';
    if (next && confirm('Zastąpić obecne wpisy kopią? Liczba okresów w kopii: ' + next.periods.length + '.')) commit(next, 'Wczytano kopię');
  }

  $('prev').onclick = () => move(-1);
  $('next').onclick = () => move(1);
  $('month').onclick = () => { selected = now; view = ym(now); render(); };
  $('a-start').onclick = () => act(C.markStart, r => r.periods.length === state.periods.length ? 'Przesunięto początek okresu' : 'Zapisano początek okresu');
  $('a-end').onclick = () => act(C.markEnd, 'Zapisano koniec okresu');
  $('a-spot').onclick = () => act(C.toggleSpotting, state.spotting.includes(selected) ? 'Usunięto barwienie' : 'Zapisano barwienie');
  $('a-remove').onclick = () => act(C.removePeriod, 'Usunięto okres');
  document.querySelectorAll('[data-flow]').forEach(b => { b.onclick = () => act((s, d, n) => C.setFlow(s, d, +b.dataset.flow, n)); });
  document.querySelectorAll('[data-symptom]').forEach(b => { b.onclick = () => act((s, d, n) => C.toggleSymptom(s, d, b.dataset.symptom, n)); });
  ['s-auto', 's-cycle', 's-length'].forEach(id => { $(id).onchange = saveSettings; });
  $('export').onclick = exportBackup;
  $('import').onclick = () => $('file').click();
  $('file').onchange = importBackup;
  document.querySelectorAll('nav button').forEach(b => { b.onclick = () => show(b.dataset.view); });
  // Druga otwarta karta zapisała zmiany: wczytaj je, zamiast nadpisywać.
  addEventListener('storage', e => { if (e.key === KEY) { state = load(); render(); } });

  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  $('install').hidden = standalone || !/iPhone|iPad/.test(navigator.userAgent);
  $('version').textContent = 'Mój cykl, wersja ' + VERSION;
  show('calendar');
  render();
  if (readFailed) toast('Nie udało się odczytać wpisów. Wczytaj kopię w Ustawieniach.');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  if ('serviceWorker' in navigator) {
    const hadWorker = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadWorker && !reloading) { reloading = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const offer = () => {
        if (!reg.waiting || !navigator.serviceWorker.controller) return;
        applyUpdate = () => { applyUpdate = null; $('toast').hidden = true; if (reg.waiting) reg.waiting.postMessage('update'); };
        hideToast();
      };
      offer();
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(); });
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) reg.update().then(offer).catch(() => {});
      });
    }).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
})();
