// Logika bez interfejsu. Dni to liczby całkowite (dni od 1970-01-01), w pliku zapisu daty RRRR-MM-DD.
(function (root) {
  'use strict';
  const MAX_LEN = 15;      // najdłuższy okres, jaki można zaznaczyć
  const MIN_CYCLE = 15;    // najmniejszy odstęp między początkami okresów
  const MAX_CYCLE = 60;    // dłuższa przerwa nie wchodzi do średniej (pewnie brakuje wpisu)
  const AVG_COUNT = 6;     // z ilu ostatnich cykli liczona jest średnia

  const toDay = (y, m, d) => Math.round(Date.UTC(y, m, d) / 864e5);
  const today = (now = new Date()) => toDay(now.getFullYear(), now.getMonth(), now.getDate());
  const toISO = n => new Date(n * 864e5).toISOString().slice(0, 10);
  function fromISO(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const t = Date.parse(s + 'T00:00:00Z');
    if (Number.isNaN(t)) return null;
    const n = Math.round(t / 864e5);
    return toISO(n) === s ? n : null;
  }

  const empty = () => ({ periods: [], spotting: [], settings: { auto: true, cycle: 28, length: 5 } });
  const clone = s => JSON.parse(JSON.stringify(s));
  const fail = error => ({ error });

  const isOngoing = (s, p, now) =>
    p.end === null && p === s.periods[s.periods.length - 1] && now >= p.start && now - p.start < MAX_LEN;
  // Ostatni dzień widoczny w kalendarzu. Bez zaznaczonego końca: do dziś, a w starym wpisie tylko początek.
  const shownEnd = (s, p, now) => p.end !== null ? p.end : isOngoing(s, p, now) ? now : p.start;
  const periodAt = (s, d, now) => s.periods.find(p => d >= p.start && d <= shownEnd(s, p, now)) || null;

  function tidy(s, now) {
    s.periods.sort((a, b) => a.start - b.start);
    s.spotting = [...new Set(s.spotting)].filter(d => !periodAt(s, d, now)).sort((a, b) => a - b);
    return { state: s };
  }

  function markStart(state, d, now) {
    if (d > now) return fail('Ten dzień jeszcze nie nadszedł.');
    const s = clone(state);
    const near = s.periods.find(p => p.start > d && p.start - d < MIN_CYCLE) || periodAt(s, d, now);
    const others = s.periods.filter(p => p !== near);
    const prev = others.filter(p => p.start <= d).pop();
    const next = others.find(p => p.start > d);
    if (prev && d - prev.start < MIN_CYCLE)
      return fail('Poprzedni okres zaczął się kilka dni wcześniej. Aby go wydłużyć, wybierz „Koniec okresu”.');
    if (next && next.start - d < MIN_CYCLE) return fail('Ten dzień jest za blisko następnego okresu.');
    if (near) {
      if (near.end !== null && near.end - d >= MAX_LEN) return fail('Okres byłby dłuższy niż 15 dni. Najpierw popraw jego koniec.');
      near.start = d;
    } else s.periods.push({ start: d, end: null });
    return tidy(s, now);
  }

  function markEnd(state, d, now) {
    if (d > now) return fail('Ten dzień jeszcze nie nadszedł.');
    const s = clone(state);
    const p = s.periods.filter(q => q.start <= d).pop();
    if (!p || d - p.start >= MAX_LEN) return fail('Najpierw zaznacz początek tego okresu.');
    p.end = d;
    return tidy(s, now);
  }

  function toggleSpotting(state, d, now) {
    if (d > now) return fail('Ten dzień jeszcze nie nadszedł.');
    const s = clone(state);
    if (s.spotting.includes(d)) s.spotting = s.spotting.filter(x => x !== d);
    else if (periodAt(s, d, now)) return fail('Ten dzień należy do okresu. Najpierw popraw początek lub koniec okresu.');
    else s.spotting.push(d);
    return tidy(s, now);
  }

  function removePeriod(state, d, now) {
    const s = clone(state), p = periodAt(s, d, now);
    if (!p) return fail('W tym dniu nie ma okresu.');
    s.periods = s.periods.filter(q => q !== p);
    return tidy(s, now);
  }

  const mean = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;

  function summary(s, now) {
    const history = s.periods.map((p, i) => {
      const next = s.periods[i + 1];
      const cycle = next ? next.start - p.start : null;
      return {
        start: p.start, end: p.end, ongoing: isOngoing(s, p, now),
        length: p.end === null ? null : p.end - p.start + 1,
        cycle, skipped: cycle !== null && cycle > MAX_CYCLE,
        spotting: s.spotting.filter(d => d < p.start && p.start - d <= 7).length
      };
    });
    const avgCycle = mean(history.filter(h => h.cycle && !h.skipped).map(h => h.cycle).slice(-AVG_COUNT));
    const avgLength = mean(history.filter(h => h.length).map(h => h.length).slice(-AVG_COUNT));
    const cycle = s.settings.auto && avgCycle ? avgCycle : s.settings.cycle;
    const length = s.settings.auto && avgLength ? avgLength : s.settings.length;
    const last = history[history.length - 1] || null;
    const forecast = [];
    if (last) for (let d = last.start + cycle; forecast.length < 6; d += cycle)
      if (d >= now) forecast.push({ start: d, end: d + length - 1 });
    let status = { kind: 'empty' };
    if (last) {
      const left = last.start + cycle - now;
      if (last.ongoing) status = { kind: 'ongoing', day: now - last.start + 1 };
      else if (left > 0) status = { kind: 'wait', days: left };
      else if (left === 0) status = { kind: 'today' };
      else if (-left < cycle) status = { kind: 'late', days: -left };
      else status = { kind: 'stale' };
    }
    return { history, avgCycle, avgLength, cycle, length, forecast, status };
  }

  function serialize(s) {
    return {
      app: 'moj-cykl', format: 1,
      periods: s.periods.map(p => ({ start: toISO(p.start), end: p.end === null ? null : toISO(p.end) })),
      spotting: s.spotting.map(toISO), settings: { ...s.settings }
    };
  }

  const inRange = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

  // Zwraca stan albo null, gdy dane są uszkodzone lub pochodzą z innej aplikacji.
  function parse(o, now) {
    if (!o || o.app !== 'moj-cykl' || o.format !== 1 || !Array.isArray(o.periods) || !Array.isArray(o.spotting)) return null;
    const s = empty();
    for (const p of o.periods) {
      const start = fromISO(p && p.start), end = p && p.end === null ? null : fromISO(p && p.end);
      if (start === null || (end === null && p.end !== null)) return null;
      if (end !== null && (end < start || end - start >= MAX_LEN)) return null;
      s.periods.push({ start, end });
    }
    s.periods.sort((a, b) => a.start - b.start);
    if (s.periods.some((p, i) => i && p.start - s.periods[i - 1].start < MIN_CYCLE)) return null;
    s.spotting = o.spotting.map(fromISO);
    if (s.spotting.includes(null)) return null;
    const c = o.settings || {};
    if (typeof c.auto === 'boolean') s.settings.auto = c.auto;
    if (inRange(c.cycle, MIN_CYCLE, MAX_CYCLE)) s.settings.cycle = c.cycle;
    if (inRange(c.length, 1, MAX_LEN)) s.settings.length = c.length;
    return tidy(s, now).state;
  }

  const api = { MAX_LEN, MIN_CYCLE, MAX_CYCLE, toDay, today, toISO, fromISO, empty, periodAt, shownEnd,
    markStart, markEnd, toggleSpotting, removePeriod, summary, serialize, parse, inRange };
  if (typeof module !== 'undefined') module.exports = api; else root.Cykl = api;
})(typeof self !== 'undefined' ? self : this);
