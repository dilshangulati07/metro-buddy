// app.js - UI wiring for Metro Buddy.

import { buildGraph, findRoutes, endsOf } from './route.js';
import { loadLandmarks, resolveEnd, searchLandmarks, searchMap, spotId } from './endpoints.js';
import { priceRoute, PASSENGERS } from './fares.js';
import { legDirection, terminusOf, stationPlatforms } from './platforms.js';
import { nearestPlaces } from './geo.js';
import { createMap } from './map.js';
import { loadCafes, cafesNear, kafeLink } from './cafes.js';
import { t, setLang, getLang, nameOf, altNameOf, labelOf } from './i18n.js';
import * as store from './storage.js';
import { track } from './track.js';
import { loadAlerts, activeAlerts, alertsFor, routeScope } from './live.js';
import { openReport } from './report.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const EXAMPLES = [
  ['mo-chit', 'siam'],
  ['suvarnabhumi', 'asok'],
  ['bang-wa', 'saphan-taksin'],
  ['hua-lamphong', 'chatuchak-park'],
];

const state = {
  data: null,
  graph: null,
  checks: [],
  from: null, // place id, "lm:<slug>" landmark or "pt:<lat,lng,name>" map spot
  to: null,
  fromNode: null, // a station node the person picked (BTS or MRT side), or null = fastest
  toNode: null,
  choices: null, // station options shown under the result
  routes: null,
  tab: 'fastest',
  passenger: 'adult',
  cafes: undefined, // undefined = loading, null = unavailable, [] = loaded
  map: null,
  index: [],
};

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
init();

async function init() {
  const preferred = store.load('lang', null) || ((navigator.language || '').toLowerCase().startsWith('th') ? 'th' : 'en');
  setLang(preferred);
  const savedPassenger = store.load('passenger', 'adult');
  state.passenger = PASSENGERS.includes(savedPassenger) ? savedPassenger : 'adult';
  applyStatic();
  syncPassenger();
  $('#planner-status').textContent = t('loadingStations');

  try {
    const [data, checks] = await Promise.all([
      fetch('/data/transit.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      // Fares checked at ticket machines. Optional: an empty list if missing.
      fetch('/data/fare-checks.json').then((r) => (r.ok ? r.json() : { checks: [] })).catch(() => ({ checks: [] })),
      // Malls, sights, hospitals... near stations. Optional: an empty list if missing.
      loadLandmarks(),
    ]);
    state.data = data;
    state.checks = Array.isArray(checks.checks) ? checks.checks : [];
  } catch {
    $('#planner').setAttribute('aria-busy', 'false');
    $('#planner-status').textContent = t('loadFailed');
    return;
  }
  state.graph = buildGraph(state.data);
  buildIndex();
  loadAlerts().then(() => {
    renderAlerts();
    if (state.routes) renderResult();
    if (!$('#view-station').hidden) renderStation(resolvePlace(currentStationId()));
  });

  state.map = createMap({
    scroller: $('#map-scroll'),
    canvas: $('#map-canvas'),
    pop: $('#map-pop'),
    graph: state.graph,
    badgesHtml,
    onAction: (act, placeId) => {
      if (act === 'info') return go(`#station=${placeId}`);
      if (act === 'from') setEnd('from', placeId, true);
      if (act === 'to') setEnd('to', placeId, true);
      if (state.from && state.to) planRoute();
      else {
        $('#plan').scrollIntoView();
        $(act === 'from' ? '#to-input' : '#from-input').focus({ preventScroll: true });
      }
    },
  });
  $('#zoom-in').addEventListener('click', () => state.map.zoomIn());
  $('#zoom-out').addEventListener('click', () => state.map.zoomOut());
  $('#zoom-fit').addEventListener('click', () => state.map.fit());

  renderLegend();
  renderFares();
  renderSaved();
  renderQuick();
  renderExamples();
  wireCombo('from');
  wireCombo('to');
  wirePlanner();

  // Ready: enable the form.
  $$('.combo__input').forEach((i) => { i.disabled = false; });
  $('.planner__go').disabled = false;
  $('#planner').setAttribute('aria-busy', 'false');
  $('#planner-status').textContent = '';

  $('#lang-toggle').addEventListener('click', () => {
    setLang(getLang() === 'en' ? 'th' : 'en');
    store.save('lang', getLang());
    track('lang', getLang());
    applyStatic();
    refreshAll();
  });

  window.addEventListener('hashchange', readHash);
  readHash();

  loadCafes().then((cafes) => {
    state.cafes = cafes;
    renderCafes();
    if (!$('#view-station').hidden) renderStation(resolvePlace(currentStationId()));
  });
}

// ---------------------------------------------------------------------------
// Static text + language
// ---------------------------------------------------------------------------
function applyStatic() {
  $$('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  $$('[data-i18n-ph]').forEach((n) => { n.placeholder = t(n.dataset.i18nPh); });
  $$('[data-i18n-aria]').forEach((n) => { n.setAttribute('aria-label', t(n.dataset.i18nAria)); });
  $$('[data-i18n-alt]').forEach((n) => { n.alt = t(n.dataset.i18nAlt); });
  $('#lang-toggle').lang = getLang() === 'en' ? 'th' : 'en';
}

function refreshAll() {
  renderAlerts();
  if (!state.graph) return;
  syncInputs();
  renderLegend();
  renderFares();
  renderSaved();
  renderQuick();
  renderExamples();
  state.map.rerender();
  if (state.routes) renderResult();
  renderCafes();
  if (!$('#view-station').hidden) renderStation(resolvePlace(currentStationId()));
}

// ---------------------------------------------------------------------------
// Station search (English, Thai, aliases, codes)
// ---------------------------------------------------------------------------
const norm = (s) => String(s).toLowerCase().normalize('NFKC').replace(/[\s\-–.'’()]/g, '');

function buildIndex() {
  state.index = [...state.graph.places.values()].map((place) => {
    const nodes = place.stations.map((id) => state.graph.stations.get(id));
    const terms = [place.name_en, place.name_th, ...nodes.flatMap((s) => [s.code, ...(s.aliases || [])])];
    return { place, terms: terms.map(norm), en: norm(place.name_en), th: norm(place.name_th) };
  });
}

/** Stations first, then landmarks. Each hit: { id, place?, landmark? }. */
function search(query) {
  const q = norm(query);
  if (!q) return [];
  const scored = [];
  for (const item of state.index) {
    let score = 0;
    if (item.en === q || item.th === q) score = 100;
    else if (item.en.startsWith(q) || item.th.startsWith(q)) score = 80;
    else if (item.terms.some((term) => term === q)) score = 75;
    else if (item.terms.some((term) => term.startsWith(q))) score = 60;
    else if (item.terms.some((term) => term.includes(q))) score = 40;
    if (score) scored.push({ id: item.place.id, place: item.place, score: score - item.en.length / 100 });
  }
  for (const { landmark, score } of searchLandmarks(q, norm)) {
    scored.push({ id: landmark.id, landmark, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 8);
}

/** The resolved end ("from"/"to") with the station the person picked, if any. */
function endOf(which) {
  return resolveEnd(state.graph, state[which], state[`${which}Node`]);
}

/** Station place used for the map, cafés and station info for one end. */
function endPlace(which) {
  const end = state[which] && endOf(which);
  return end ? end.place || null : null;
}

/** Short "near Asok · 3 min walk" text for a landmark search hit. */
function nearText(landmark) {
  const end = resolveEnd(state.graph, landmark.id);
  if (!end || end.far) return t('noStationNear');
  const first = end.options[0];
  return t(end.taxi ? 'nearByTaxi' : 'nearStation', stationName(first.id), first.minutes);
}

function lineOf(id) { return state.graph.lines.get(id); }
function stationOf(id) { return state.graph.stations.get(id); }
function stationName(id) { return nameOf(stationOf(id)); }

/** Small code badges (N8, BL13) in each line's colour. */
function badgesHtml(place) {
  return place.stations.map((id) => {
    const st = stationOf(id);
    const line = lineOf(st.line);
    return `<span class="badge" style="background:${line.color};color:${line.text}" title="${esc(labelOf(line))}">${esc(st.code)}</span>`;
  }).join('');
}

/** Rounded line pill in the official colour ("BTS Sukhumvit"). */
function pill(line) {
  return `<span class="pill-line" style="--bg:${line.color};--fg:${line.text}">${esc(labelOf(line))}</span>`;
}

// ---------------------------------------------------------------------------
// Service alerts (posted from the admin dashboard; see live.js)
// ---------------------------------------------------------------------------
const ALERT_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l7.2 12.6H2.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 8.2v3.6M10 14v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/** "18:00", or "Sat 18:00" when it isn't today (Bangkok time). */
function alertTime(iso) {
  const d = new Date(iso);
  const opts = { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false };
  const day = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const locale = getLang() === 'th' ? 'th-TH' : 'en-GB';
  return day(d) === day(new Date()) ? d.toLocaleTimeString(locale, opts) : d.toLocaleString(locale, { ...opts, weekday: 'short', day: 'numeric', month: 'short' });
}

function alertHtml(a) {
  const th = getLang() === 'th';
  const title = (th && a.title_th) || a.title_en;
  const body = (th && a.body_th) || a.body_en;
  const lines = a.lines.map((id) => lineOf(id)).filter(Boolean);
  return `<details class="alert alert--${esc(a.severity)}" data-alert="${esc(a.id)}">
    <summary>${ALERT_ICON}<span class="alert__sev">${esc(t(`sev_${a.severity}`))}</span>${lines.map(pill).join('')}<span class="alert__title">${esc(title)}</span>${a.ends_at ? `<span class="alert__until">${esc(t('alertUntil', alertTime(a.ends_at)))}</span>` : ''}</summary>
    <div class="alert__body">${body ? `<p>${esc(body)}</p>` : ''}${a.stations.length ? `<p class="alert__stations">${a.stations.map((id) => stationOf(id)).filter(Boolean).map((s) => `<a href="#station=${esc(s.place)}">${esc(nameOf(s))}</a>`).join(', ')}</p>` : ''}${a.url ? `<p><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(t('alertMore'))} ↗</a></p>` : ''}</div>
  </details>`;
}

function renderAlerts() {
  const box = $('#alerts');
  if (!box || !state.graph) return;
  const list = activeAlerts();
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<div class="wrap"><p class="visually-hidden">${esc(t('alertsLabel'))}</p>${list.map(alertHtml).join('')}</div>` : '';
}

document.addEventListener('toggle', (e) => {
  if (e.target.matches?.('details[data-alert]') && e.target.open) track('alert_open', e.target.dataset.alert);
}, true);
document.addEventListener('click', (e) => {
  const cafe = e.target.closest('a[data-cafe]');
  if (cafe) track('cafe', cafe.dataset.cafe);
});

// ---------------------------------------------------------------------------
// Combobox
// ---------------------------------------------------------------------------
const PIN = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 18s5.5-5.2 5.5-9.3A5.5 5.5 0 004.5 8.7C4.5 12.8 10 18 10 18z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="8.6" r="2" fill="currentColor"/></svg>';
const LENS = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12.5 12.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function wireCombo(which) {
  const input = $(`#${which}-input`);
  const list = $(`#${which}-list`);
  const clear = input.parentElement.querySelector('.combo__clear');
  let options = []; // [{ id } | { map: true } | { spot }]
  let active = -1;
  let mapToken = 0;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; input.removeAttribute('aria-activedescendant'); };

  const optHtml = (o, i) => {
    const sel = `aria-selected="${i === active}"`;
    if (o.place) {
      return `<li class="combo__opt" role="option" id="${which}-opt-${i}" data-i="${i}" ${sel}>
          <span class="combo__opt-names"><span class="combo__opt-main">${esc(nameOf(o.place))}</span><span class="combo__opt-alt">${esc(altNameOf(o.place))}</span></span>
          <span class="badges">${badgesHtml(o.place)}</span></li>`;
    }
    if (o.landmark) {
      return `<li class="combo__opt combo__opt--poi" role="option" id="${which}-opt-${i}" data-i="${i}" ${sel}>
          <span class="combo__icon">${PIN}</span>
          <span class="combo__opt-names"><span class="combo__opt-main">${esc(nameOf(o.landmark))}</span><span class="combo__opt-alt">${esc(nearText(o.landmark))}</span></span></li>`;
    }
    if (o.spot) {
      return `<li class="combo__opt combo__opt--poi" role="option" id="${which}-opt-${i}" data-i="${i}" ${sel}>
          <span class="combo__icon">${PIN}</span>
          <span class="combo__opt-names"><span class="combo__opt-main">${esc(o.spot.name)}</span><span class="combo__opt-alt">${esc(o.spot.near)}</span></span></li>`;
    }
    return `<li class="combo__opt combo__opt--map" role="option" id="${which}-opt-${i}" data-i="${i}" ${sel}>
        <span class="combo__icon">${LENS}</span>
        <span class="combo__opt-names"><span class="combo__opt-main">${esc(t('searchMap', input.value.trim()))}</span><span class="combo__opt-alt">${esc(t('searchMapHint'))}</span></span></li>`;
  };

  const paint = (emptyText) => {
    list.innerHTML = options.length ? options.map(optHtml).join('') : `<li class="combo__empty">${esc(emptyText || t('noMatch'))}</li>`;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const renderList = () => {
    const q = input.value.trim();
    if (!q) { close(); return; }
    options = search(q);
    if (q.length >= 3) options.push({ map: true });
    paint();
  };

  // Ask OpenStreetMap for the typed text (one request per click, never per key).
  const runMapSearch = async () => {
    const q = input.value.trim();
    const token = ++mapToken;
    list.innerHTML = `<li class="combo__empty">${esc(t('searchingMap'))}</li>`;
    try {
      const hits = await searchMap(q, getLang());
      if (token !== mapToken) return;
      options = hits.map((h) => {
        const id = spotId(h.lat, h.lng, h.name);
        const end = resolveEnd(state.graph, id);
        const near = end && !end.far ? t(end.taxi ? 'nearByTaxi' : 'nearStation', stationName(end.options[0].id), end.options[0].minutes) : t('noStationNear');
        return { spot: { id, name: h.name, near: h.detail ? `${near} · ${h.detail}` : near, far: !end || end.far } };
      });
      active = -1;
      paint(t('mapNoResults'));
      track('map_search', q.slice(0, 40));
    } catch {
      if (token === mapToken) { options = []; paint(t('mapFailed')); }
    }
  };

  const choose = (o) => {
    if (!o) return;
    if (o.map) { runMapSearch(); return; }
    const id = o.id || o.spot?.id;
    if (o.spot?.far) { $('#planner-status').textContent = t('noStationNearLong', o.spot.name); close(); return; }
    setEnd(which, id, true);
    close();
    if (state.from && state.to) planRoute();
    else if (which === 'from') $('#to-input').focus();
  };

  input.addEventListener('input', () => {
    active = -1;
    mapToken += 1;
    if (state[which]) { state[which] = null; state[`${which}Node`] = null; state.map.setEnds(endPlace('from'), endPlace('to')); }
    clear.hidden = !input.value;
    renderList();
  });
  input.addEventListener('focus', () => { if (input.value && !state[which]) renderList(); input.select(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (list.hidden) renderList();
      if (!options.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      $$('.combo__opt', list).forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
      input.setAttribute('aria-activedescendant', `${which}-opt-${active}`);
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      if (!list.hidden && options.length) {
        e.preventDefault();
        choose(options[Math.max(active, 0)]);
      }
    } else if (e.key === 'Escape') {
      close();
    }
  });
  list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus
  list.addEventListener('click', (e) => {
    const opt = e.target.closest('.combo__opt');
    if (opt) choose(options[+opt.dataset.i]);
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    state[which] = null;
    state[`${which}Node`] = null;
    state.map.setEnds(endPlace('from'), endPlace('to'));
    input.focus();
  });
}

/** Set From or To (a station place, landmark or map spot). `remember` adds stations to the quick chips. */
function setEnd(which, id, remember = false) {
  if (!id || !resolveEnd(state.graph, id)) return;
  if (state[which] !== id) state[`${which}Node`] = null;
  state[which] = id;
  if (remember && state.graph.places.has(id)) { store.addRecentStation(id); renderQuick(); }
  syncInputs();
  state.map.setEnds(endPlace('from'), endPlace('to'));
}

function syncInputs() {
  for (const which of ['from', 'to']) {
    const input = $(`#${which}-input`);
    const end = state[which] && endOf(which);
    if (end) input.value = nameOf(end);
    input.parentElement.querySelector('.combo__clear').hidden = !input.value;
  }
}

function syncPassenger() {
  $$('#passenger [data-passenger]').forEach((b) => {
    const on = b.dataset.passenger === state.passenger;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------
function wirePlanner() {
  $('#planner').addEventListener('submit', (e) => {
    e.preventDefault();
    // Accept a typed name that was never picked from the list.
    for (const which of ['from', 'to']) {
      if (!state[which]) {
        const first = search($(`#${which}-input`).value)[0];
        if (first) setEnd(which, first.id, true);
      }
    }
    planRoute();
  });

  $('#swap-btn').addEventListener('click', swapEnds);

  // Passenger type: a radio group, remembered in the browser.
  const seg = $('#passenger');
  const pick = (type) => {
    state.passenger = type;
    store.save('passenger', type);
    track('passenger', type);
    syncPassenger();
    if (state.routes) renderResult();
  };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-passenger]');
    if (b) pick(b.dataset.passenger);
  });
  seg.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    const next = PASSENGERS[(PASSENGERS.indexOf(state.passenger) + step + PASSENGERS.length) % PASSENGERS.length];
    pick(next);
    seg.querySelector(`[data-passenger="${next}"]`).focus();
  });

  $('#locate-btn').addEventListener('click', () => {
    const status = $('#planner-status');
    if (!('geolocation' in navigator)) { status.textContent = t('locDenied'); return; }
    status.textContent = t('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const point = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const [best] = nearestPlaces(point, state.graph.places, state.graph.stations, 1);
        // Within walking distance: start from where you are (the walk is counted).
        const here = spotId(point.lat, point.lng, t('myLocation'));
        const end = resolveEnd(state.graph, here);
        setEnd('from', end && !end.far ? here : best.place.id, !(end && !end.far));
        status.textContent = t('locFound', nameOf(best.place), t('km', best.km * 1000));
        if (state.to) planRoute(); else $('#to-input').focus();
      },
      () => { status.textContent = t('locDenied'); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  });

  // Quick station chips fill the first empty field.
  $('#quick-list').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-place]');
    if (!chip) return;
    const which = !state.from ? 'from' : !state.to ? 'to' : 'to';
    setEnd(which, chip.dataset.place, true);
    if (state.from && state.to) planRoute();
    else $(which === 'from' ? '#to-input' : '#from-input').focus();
  });

  $('#clear-recent').addEventListener('click', () => { store.clearRecent(); renderSaved(); });
  const routeChips = (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const [from, to] = rm.dataset.remove.split('|');
      store.removeFavourite(from, to);
      renderSaved();
      if (state.routes) renderResult();
      return;
    }
    const chip = e.target.closest('[data-route]');
    if (!chip) return;
    const [from, to] = chip.dataset.route.split('|');
    setEnd('from', from);
    setEnd('to', to);
    planRoute();
  };
  $('#saved-routes').addEventListener('click', routeChips);
  $('#example-list').addEventListener('click', routeChips);
}

function swapEnds() {
  [state.from, state.to] = [state.to, state.from];
  [state.fromNode, state.toNode] = [state.toNode, state.fromNode];
  const a = $('#from-input').value;
  $('#from-input').value = $('#to-input').value;
  $('#to-input').value = a;
  syncInputs();
  state.map.setEnds(endPlace('from'), endPlace('to'));
  if (state.from && state.to) planRoute();
}

function planRoute({ fromHash = false } = {}) {
  const status = $('#planner-status');
  if (!state.from || !state.to) {
    status.textContent = t('pickBoth');
    return;
  }
  const from = endOf('from');
  const to = endOf('to');
  for (const end of [from, to]) {
    if (end && end.far) { status.textContent = t('noStationNearLong', nameOf(end)); return; }
  }
  const res = findRoutes(state.graph, from, to);
  if (!res) { status.textContent = t('noRoute'); return; }
  if (res.same || (from.place && from.place === to.place && from.kind === 'place' && to.kind === 'place')) { status.textContent = t('samePlace'); return; }
  const far = [from, to].find((e) => e.taxi);
  const farEnds = far && res.fastest ? endsOf(res.fastest) : null;
  status.textContent = far && farEnds ? t('taxiStatus', nameOf(far), stationName(far === from ? farEnds.board : farEnds.alight)) : '';
  state.routes = res;
  state.tab = 'fastest';
  state.choices = stationChoices(from, to);
  store.addRecent(state.from, state.to);
  track('route', `${state.from}>${state.to}`);
  const hash = routeHash();
  if (location.hash !== hash) history.replaceState(null, '', hash);
  state.map.setEnds(endPlace('from'), endPlace('to'));
  renderResult();
  renderSaved();
  renderCafes();
  // Highlight the route on the map straight away (without scrolling the page to it).
  requestAnimationFrame(() => state.map.focusRoute(currentRoute().legs, { animate: false }));
  if (!fromHash || window.innerWidth < 960) $('#result').scrollIntoView({ block: 'start' });
}

function routeHash() {
  const enc = (v) => encodeURIComponent(v).replace(/%3A/g, ':').replace(/%2C/g, ',');
  let h = `#from=${enc(state.from)}&to=${enc(state.to)}`;
  if (state.fromNode) h += `&fn=${state.fromNode}`;
  if (state.toNode) h += `&tn=${state.toNode}`;
  return h;
}

/**
 * The stations a person could start or finish at, with the trip time from
 * each: both sides of an interchange (BTS Bang Wa / MRT Bang Wa), or the
 * stations around a landmark. Only shown when there is a real choice.
 */
function stationChoices(from, to) {
  const build = (which, end, other) => {
    const all = resolveEnd(state.graph, state[which]); // ignore the current pick
    const opts = all.options.slice(0, 4);
    if (opts.length < 2) return null;
    return opts.map((o) => {
      const forced = resolveEnd(state.graph, state[which], o.id);
      const r = which === 'from' ? findRoutes(state.graph, forced, other) : findRoutes(state.graph, other, forced);
      return { node: o.id, walk: o.minutes, taxi: !!o.taxi, minutes: r && !r.same && r.fastest ? r.fastest.minutes : null };
    }).filter((o) => o.minutes != null);
  };
  return { from: build('from', from, to), to: build('to', to, from) };
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------
function currentRoute() {
  return state.tab === 'fewest' && state.routes.fewest ? state.routes.fewest : state.routes.fastest;
}

const ICON = {
  arrow: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevron: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7v4.2M8 4.6v.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/** "47 THB" when exact, "about 45 THB" for estimates. */
function money(amount, exact) {
  return exact ? t('baht', amount) : t('aboutBaht', amount);
}

// Bangkok meter taxi: 35 baht for the first km, then about 6.5-7 baht a km
// plus a little for traffic. Motorbike taxis cost about the same for short hops.
function taxiFare(km) {
  const road = km * 1.3;
  const low = Math.round((35 + Math.max(0, road - 1) * 6.5) / 10) * 10;
  return [low, low + 40];
}

/** A clear box when one end has no station in walking distance. */
function taxiNote(route, from, to) {
  const ends = endsOf(route);
  const rows = [];
  for (const [end, node, mins, key] of [[from, ends.board, route.access.from, 'taxiNoteFrom'], [to, ends.alight, route.access.to, 'taxiNoteTo']]) {
    if (!end?.taxi) continue;
    const opt = end.options.find((o) => o.id === node) || end.options[0];
    const st = stationOf(node);
    const [lo, hi] = taxiFare(opt.km);
    const near = end.options[0];
    const chip = (o) => { const s2 = stationOf(o.id); const l = lineOf(s2.line); return `<span class="badge" style="background:${l.color};color:${l.text}">${esc(s2.code)}</span> <b>${esc(nameOf(s2))}</b> · ${esc(t('kmAway', o.km.toFixed(1)))}`; };
    rows.push(`<div class="taxi-note__row">
      <p class="taxi-note__title">${ICON_TAXI}${esc(t('taxiNoteTitle', nameOf(end)))}</p>
      <p>${esc(t('taxiNearest'))} ${chip(near)}</p>
      ${near.id !== opt.id ? `<p>${esc(t('taxiQuicker'))} ${chip(opt)}</p>` : ''}
      <p>${esc(t(key, nameOf(st), nameOf(end), mins, lo, hi))}</p>
    </div>`);
  }
  return rows.length ? `<div class="taxi-note" role="note">${rows.join('')}</div>` : '';
}
const ICON_TAXI = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path fill-rule="evenodd" d="M9 4h6l.7 2.6c.9.1 1.6.6 2 1.4l1.4 3.1c.6.3.9.9.9 1.6V17a1 1 0 0 1-1 1h-1.2a2.3 2.3 0 0 1-4.5 0h-2.6a2.3 2.3 0 0 1-4.5 0H5a1 1 0 0 1-1-1v-4.3c0-.7.3-1.3.9-1.6L6.3 8c.4-.8 1.1-1.3 2-1.4L9 4Zm-.6 4.6c-.3 0-.6.2-.7.5l-1 2.2h10.6l-1-2.2c-.1-.3-.4-.5-.7-.5H8.4Z"/></svg>';

function renderResult() {
  const section = $('#result');
  const inner = $('#result-inner');
  const route = currentRoute();
  const fare = priceRoute(state.data, state.graph, route.legs, state.checks);
  const from = endOf('from');
  const to = endOf('to');
  const total = fare.totals[state.passenger];
  state.map.showRoute(route.legs);

  const tabs = state.routes.fewest
    ? `<div class="tabs" role="tablist">
        ${['fastest', 'fewest'].map((k) => {
          const r = state.routes[k];
          return `<button type="button" class="tab" role="tab" data-tab="${k}" aria-selected="${state.tab === k}">${esc(t(k))} · ${esc(t('min', r.minutes))} · ${esc(t('changes', r.changes))}</button>`;
        }).join('')}
      </div>`
    : '';

  const fav = store.isFavourite(state.from, state.to);
  const fareValue = `${total.exact ? '' : `<span class="approx">${esc(t('aboutWord'))}</span>`}${total.amount}<small>${esc(t('unit'))}</small>`;

  const hits = alertsFor(routeScope(route));
  inner.innerHTML = `
    ${taxiNote(route, from, to)}
    ${hits.length ? `<div class="route-alerts" role="note"><p class="route-alerts__title">${esc(t('alertOnRoute'))}</p>${hits.map(alertHtml).join('')}</div>` : ''}
    <div class="summary" role="group" aria-label="${esc(nameOf(from))} - ${esc(nameOf(to))}">
      <h2 class="summary__route"><span>${esc(nameOf(from))}</span>${ICON.arrow}<span>${esc(nameOf(to))}</span></h2>
      <div class="summary__stats">
        ${stat(t('totalTime'), `${route.minutes}<small>${esc(t('minutes'))}</small>`)}
        ${stat(`${t('totalFare')} · ${t(state.passenger)}`, fareValue)}
        ${stat(t('changesLabel'), String(route.changes))}
      </div>
      ${tabs}
      ${choicesHtml(route)}
    </div>
    <article class="card card--main journey">
      <ol class="tl">${timeline(route, from, to)}</ol>
    </article>
    <div class="side">
      <aside class="card card--main fare">${fareCard(fare)}</aside>
      <div class="card actions">
        <button type="button" class="btn" data-act="fav" aria-pressed="${fav}">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path class="star" d="M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
          ${esc(fav ? t('saved') : t('save'))}
        </button>
        <button type="button" class="btn" data-act="return">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7h11l-3-3M16 13H5l3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${esc(t('returnTrip'))}
        </button>
        <button type="button" class="btn" data-act="share">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.5 11.5l3-3M7 9.5l-2 2a2.8 2.8 0 004 4l2-2M13 10.5l2-2a2.8 2.8 0 00-4-4l-2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          ${esc(t('share'))}
        </button>
        <button type="button" class="btn" data-act="map">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5l5-2 5 2 5-2v12l-5 2-5-2-5 2z M7.5 3v12 M12.5 5v12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
          ${esc(t('showOnMap'))}
        </button>
        <a class="btn" href="#station=${endsOf(route).alight ? stationOf(endsOf(route).alight).place : to.place}" style="grid-column:1 / -1">${esc(t('stationInfo'))}: ${esc(stationName(endsOf(route).alight))}</a>
        <button type="button" class="btn btn--quiet" data-act="report" style="grid-column:1 / -1">${esc(t('report'))}</button>
      </div>
    </div>`;

  section.hidden = false;
  $('#empty-state').hidden = true;
  $$('[data-pick]', inner).forEach((b) => b.addEventListener('click', () => {
    const [which, node] = b.dataset.pick.split('|');
    state[`${which}Node`] = node || null;
    track('pick_station', node || 'auto');
    planRoute({ fromHash: true });
  }));
  $$('[data-tab]', inner).forEach((b) => b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    renderResult();
    state.map.focusRoute(currentRoute().legs);
  }));
  $('[data-act="fav"]', inner).addEventListener('click', () => {
    store.toggleFavourite(state.from, state.to);
    if (store.isFavourite(state.from, state.to)) track('save', `${state.from}>${state.to}`);
    renderResult();
    renderSaved();
  });
  $('[data-act="return"]', inner).addEventListener('click', swapEnds);
  $('[data-act="report"]', inner).addEventListener('click', () => openReport({
    about: `${nameOf(from)} → ${nameOf(to)}`,
    context: {
      from: state.from,
      to: state.to,
      passenger: state.passenger,
      shown: fare.parts.map((p) => ({ system: p.system, from: p.from, to: p.to, adult: p.fares.adult.amount, status: p.fares.adult.status })),
    },
    onDone: toast,
  }));
  $('[data-act="share"]', inner).addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}${routeHash()}`;
    track('share', `${state.from}>${state.to}`);
    try { await navigator.clipboard.writeText(url); toast(t('copied')); } catch { prompt('', url); }
  });
  $('[data-act="map"]', inner).addEventListener('click', () => {
    $('#network').scrollIntoView();
    requestAnimationFrame(() => state.map.focusRoute(route.legs));
  });
}

/** "Start at" / "Finish at" chips: every station option with its trip time. */
function choicesHtml(route) {
  if (!state.choices) return '';
  const { board, alight } = endsOf(route);
  const used = { from: board, to: alight };
  const rows = ['from', 'to'].map((which) => {
    const opts = state.choices[which];
    if (!opts || opts.length < 2) return '';
    const best = Math.min(...opts.map((o) => o.minutes));
    const chips = opts.map((o) => {
      const st = stationOf(o.node);
      const line = lineOf(st.line);
      const on = o.node === used[which];
      const extra = o.walk ? ` · ${t(o.taxi ? 'taxiMin' : 'walkMin', o.walk)}` : '';
      return `<button type="button" class="pick" data-pick="${which}|${o.node}" aria-pressed="${on}">
        <span class="badge" style="background:${line.color};color:${line.text}">${esc(st.code)}</span>
        <span class="pick__name">${esc(labelOf(line))} · ${esc(nameOf(st))}</span>
        <span class="pick__min">${esc(t('min', o.minutes))}${o.minutes === best ? ` · ${esc(t('quickest'))}` : ''}${esc(extra)}</span>
      </button>`;
    }).join('');
    const auto = state[`${which}Node`] ? `<button type="button" class="pick pick--auto" data-pick="${which}|">${esc(t('autoPick'))}</button>` : '';
    return `<div class="picks"><p class="picks__label">${esc(t(which === 'from' ? 'pickStart' : 'pickFinish'))}</p><div class="picks__row">${chips}${auto}</div></div>`;
  }).join('');
  return rows ? `<div class="picks-wrap">${rows}</div>` : '';
}

function stat(label, value) {
  return `<div class="sstat"><div class="sstat__label">${esc(label)}</div><div class="sstat__value">${value}</div></div>`;
}

function note(text, info = false) {
  return `<p class="note${info ? ' note--info' : ''}">${ICON.info}<span>${esc(text)}</span></p>`;
}

/** "Platform 2 · towards Kheha", or just "towards Kheha" when the platform isn't confirmed. */
function directionText(leg) {
  const dir = legDirection(state.graph, leg);
  const towards = dir.via ? t('towardsVia', stationName(dir.towards), stationName(dir.via)) : t('towards', stationName(dir.towards));
  return { dir, towards, platform: dir.platform ? platLabel(dir.platform.no) : null };
}

function directionHtml(d) {
  return d.platform
    ? `<span class="plat">${esc(d.platform)}</span><strong>${esc(d.towards)}</strong>`
    : `<strong>${esc(cap(d.towards))}</strong>`;
}

/** "Platform 2", or "Platforms 1, 2" when two platforms serve one direction. */
const platLabel = (no) => (String(no).includes(',') ? t('platforms', no) : t('platform', no));

const cap = (s) => (getLang() === 'en' ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Vertical timeline: a node for the start, every change and the end, with a
 * coloured rail for each ride between them.
 */
function timeline(route, from, to) {
  const legs = route.legs;
  const rides = legs.map((l, i) => ({ l, i })).filter((x) => x.l.type === 'ride');
  const out = [];
  const color = (leg) => lineOf(leg.line).color;

  // Walk before the first ride (e.g. from a place to another of its stations).
  const firstRideIdx = rides[0].i;
  const leadWalk = legs.slice(0, firstRideIdx).filter((l) => l.type === 'walk');

  // Start node
  out.push(`<li class="tl__item tl__item--start" style="--out:${leadWalk.length ? 'transparent' : color(rides[0].l)}">
    <div class="tl__rail"><span class="tl__node"></span></div>
    <div class="tl__body"><div class="tl__kicker">${esc(t('from'))}</div>
      <div class="tl__name">${esc(nameOf(from))}</div><div class="tl__alt">${esc(altNameOf(from))}</div>
      ${route.access.from ? `<div class="tl__sub">${esc(t(from.taxi ? 'taxiFromPoi' : 'walkFromPoi', stationName(endsOf(route).board), route.access.from))}</div>` : ''}
      ${leadWalk.map((w) => `<div class="tl__sub">${esc(t('startWalk', stationName(w.to), w.minutes))}${w.note ? ` · ${esc(w.note)}` : ''}</div>`).join('')}
    </div></li>`);
  if (leadWalk.length) out.push(walkItem());

  rides.forEach(({ l: leg, i }, r) => {
    const line = lineOf(leg.line);
    const d = directionText(leg);
    const stopsN = leg.stations.length - 1;
    const middle = leg.stations.slice(1, -1);

    // Ride segment
    out.push(`<li class="tl__item tl__item--ride" style="--c:${line.color}">
      <div class="tl__rail"></div>
      <div class="tl__body tl__ride">
        <div>${pill(line)}</div>
        <div class="tl__plat">${directionHtml(d)}</div>
        <div class="tl__meta">
          ${leg.wait ? `<span>${esc(t('waitAbout', Math.round(leg.wait)))}</span>` : ''}
          <span>${esc(t('rideMin', Math.round(leg.minutes)))}</span>
        </div>
        ${middle.length
          ? `<details class="stops"><summary>${esc(t('stops', stopsN))}${ICON.chevron}</summary><ol>${middle.map((id) => `<li>${esc(stationName(id))}</li>`).join('')}</ol></details>`
          : `<div class="tl__meta"><span>${esc(t('stops', stopsN))}</span></div>`}
      </div></li>`);

    const exitId = leg.stations[leg.stations.length - 1];
    const next = rides[r + 1];
    if (!next) return;

    // Change node: what happens between this ride and the next.
    const between = legs.slice(i + 1, next.i).filter((l) => l.type === 'walk');
    const walkMin = between.reduce((s, w) => s + w.minutes, 0);
    const nd = directionText(next.l);
    const where = nd.platform ? t('platformLine', nd.platform, nd.towards) : nd.towards;
    const nextBoard = next.l.stations[0];
    const walkName = stationName(nextBoard) !== stationName(exitId) ? stationName(nextBoard) : null;
    const subs = [];
    if (walkName) subs.push(t('walkTo', walkName, walkMin));
    else if (walkMin) subs.push(t('walkThen', walkMin));
    between.forEach((w) => { if (w.note) subs.push(w.note); });
    out.push(`<li class="tl__item tl__item--change" style="--in:${line.color};--out:${color(next.l)}">
      <div class="tl__rail"><span class="tl__node"></span></div>
      <div class="tl__body">
        <div class="tl__kicker">${esc(t('getOffKicker'))}</div>
        <div class="tl__name">${esc(stationName(exitId))}</div>
        <div class="tl__change">
          <div>${esc(nd.platform ? t('changeAtGo', stationName(exitId), where) : t('changeAtTake', stationName(exitId), where))}</div>
          ${subs.length ? `<div class="tl__sub">${esc(subs.join(' · '))}</div>` : ''}
        </div>
      </div></li>`);
  });

  // Walk after the last ride (to another station of the destination place).
  const last = rides[rides.length - 1];
  const tailWalk = legs.slice(last.i + 1).filter((l) => l.type === 'walk');
  if (tailWalk.length) out.push(walkItem());
  out.push(`<li class="tl__item tl__item--end" style="--in:${tailWalk.length ? 'transparent' : color(last.l)}">
    <div class="tl__rail"><span class="tl__node"></span></div>
    <div class="tl__body"><div class="tl__kicker">${esc(t('arrive'))}</div>
      <div class="tl__name">${esc(nameOf(to))}</div><div class="tl__alt">${esc(altNameOf(to))}</div>
      ${tailWalk.map((w) => `<div class="tl__sub">${esc(t('walkTo', stationName(w.to), w.minutes))}</div>`).join('')}
      ${route.access.to ? `<div class="tl__sub">${esc(t(to.taxi ? 'taxiToPoi' : 'walkToPoi', stationName(endsOf(route).alight), route.access.to))}</div>` : ''}
    </div></li>`);
  return out.join('');
}

function walkItem() {
  return '<li class="tl__item tl__item--walk" aria-hidden="true"><div class="tl__rail"></div><div class="tl__body" style="padding:6px 0"></div></li>';
}

/** Fare card: every operator's fare for adult, student and senior, with its status. */
function fareCard(fare) {
  const th = getLang() === 'th';
  const cell = (type, f, exact) => `
    <div class="fcell${type === state.passenger ? ' is-me' : ''}">
      <div class="fcell__k">${esc(t(type))}</div>
      <div class="fcell__v">${exact ? '' : `<span class="approx">${esc(t('aboutWord'))}</span>`}${f}</div>
    </div>`;

  const statusTags = (fares) => {
    const groups = new Map();
    for (const type of PASSENGERS) {
      const s = fares[type].status;
      const key = s === 'checked' ? `checked|${fares[type].checked_on || ''}` : s;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t(type));
    }
    const all = groups.size === 1;
    return [...groups.entries()].map(([key, types]) => {
      const [s, date] = key.split('|');
      const label = s === 'official' ? t('official') : s === 'checked' ? `${t('checkedAt')}${date ? ` (${date})` : ''}` : t('estimate');
      const icon = s === 'estimate' ? '' : ICON.check;
      return `<span class="tag tag--${s}">${icon}${esc(all ? label : `${label}: ${types.join(', ')}`)}</span>`;
    }).join(' ');
  };

  const parts = fare.parts.map((p) => `
    <div class="fare__part">
      <div class="fare__op">${p.lines.map((l) => `<i class="dot" style="background:${lineOf(l).color}"></i>`).join('')}<span>${esc(th ? p.name_th : p.name_en)}</span></div>
      <div class="fare__route">${esc(stationName(p.from))} &rarr; ${esc(stationName(p.to))}</div>
      <div class="fare__grid">${PASSENGERS.map((type) => cell(type, p.fares[type].amount, p.fares[type].status !== 'estimate')).join('')}</div>
      <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">${statusTags(p.fares)}</div>
    </div>`).join('');

  const totals = fare.parts.length > 1
    ? `<div class="fare__total"><div class="fare__title">${esc(t('fareTotal'))}</div>
        <div class="fare__grid">${PASSENGERS.map((type) => cell(type, fare.totals[type].amount, fare.totals[type].exact)).join('')}</div></div>`
    : '';

  // Child notes, once each (BTS and Gold share theirs).
  const childSeen = new Set();
  const childNotes = fare.parts.map((p) => p.child).filter((c) => {
    if (!c || childSeen.has(c.en)) return false;
    childSeen.add(c.en);
    return true;
  }).map((c) => note(`${th ? c.th : c.en}${c.confirmed === false ? ` ${t('childReported')}` : ''}`, true)).join('');

  const anyEstimate = fare.parts.some((p) => PASSENGERS.some((type) => p.fares[type].status === 'estimate'));
  return `
    <div class="fare__head"><h3 class="fare__title">${esc(t('fareBreakdown'))}</h3></div>
    ${parts}
    ${totals}
    ${anyEstimate ? note(`${t('estimateNote')}`) : ''}
    ${childNotes}
    ${fare.dailyCap ? note(th ? fare.dailyCap.note_th || fare.dailyCap.note : fare.dailyCap.note, true) : ''}`;
}

// ---------------------------------------------------------------------------
// Cafés near destination
// ---------------------------------------------------------------------------
function placePoints(placeId) {
  const place = state.graph.places.get(placeId);
  return place.stations.map((id) => stationOf(id));
}

function cafeCards(near) {
  return near.map(({ cafe, m }) => `
    <li><a class="cafe" href="${esc(kafeLink(cafe))}" target="_blank" rel="noopener" data-cafe="${esc(cafe.id)}">
      <span class="cafe__top"><span class="cafe__name">${esc(cafe.name)}</span><span class="cafe__dist">${esc(t('km', m))}</span></span>
      ${cafe.description ? `<span class="cafe__desc">${esc(cafe.description)}</span>` : ''}
      <span class="cafe__more">${esc(t('onKafe'))}</span>
    </a></li>`).join('');
}

// Thai Trips ad: shown when a route starts or ends at a station where long-distance
// trains or buses leave Bangkok (the bus terminals are a short ride from these)
const GATEWAYS = {
  'krung-thep-aphiwat': 'train', 'bang-sue': 'train', 'hua-lamphong': 'train', 'don-mueang': 'train',
  'mo-chit': 'mochit', 'chatuchak-park': 'mochit', 'phahon-yothin': 'mochit', ekkamai: 'ekkamai',
};
function renderTripsAd() {
  const box = $('#trips-ad');
  const at = state.routes && [state.to, state.from].find((id) => GATEWAYS[id]);
  if (!at) { box.hidden = true; return; }
  const name = nameOf(resolveEnd(state.graph, at));
  box.innerHTML = `
    <span class="trips-ad__badge">${esc(t('tripsBadge'))}</span>
    <svg class="trips-ad__logo" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="18" fill="#10352E"/><path d="M7 23h22" stroke="#FFD27A" stroke-width="2.4" stroke-linecap="round"/><circle cx="11" cy="23" r="3.2" fill="#F6B42C"/><circle cx="25" cy="23" r="3.2" fill="#E2466A"/><path d="M11 23c0-9 14-9 14 0" fill="none" stroke="#FFF" stroke-width="2" stroke-dasharray="2.4 2.6"/></svg>
    <div><h2>${esc(t('tripsTitle', name))}</h2><p>${esc(t(GATEWAYS[at] === 'train' ? 'tripsTrain' : 'tripsBus'))}</p></div>
    <a class="trips-ad__cta" href="https://thai-trips.pages.dev/#from=bangkok" rel="noopener">${esc(t('tripsCta'))}</a>`;
  box.hidden = false;
}

function renderCafes() {
  renderTripsAd();
  const section = $('#cafes');
  if (!state.cafes || !state.to || !state.routes) { section.hidden = true; return; }
  const end = endOf('to');
  const near = cafesNear(state.cafes, end.kind === 'place' ? placePoints(end.place) : [end]);
  $('#cafes-title').textContent = `${t('nearDest')}: ${nameOf(end)}`;
  $('#cafe-list').innerHTML = near.length ? cafeCards(near) : `<li class="muted">${esc(t('noCafes'))}</li>`;
  section.hidden = false;
}

// ---------------------------------------------------------------------------
// Saved trips, recent stations, examples
// ---------------------------------------------------------------------------
function routeLabel(r) {
  const a = resolveEnd(state.graph, r.from);
  const b = resolveEnd(state.graph, r.to);
  return a && b ? { a: nameOf(a), b: nameOf(b) } : null;
}

function routeChip(r, removable) {
  const { a, b } = routeLabel(r);
  const key = `${r.from}|${r.to}`;
  return `<li class="chip-row"><button type="button" class="chip" data-route="${key}"><span>${esc(a)}</span><span class="chip__arrow">&rarr;</span><span>${esc(b)}</span></button>${removable ? `<button type="button" class="chip-x" data-remove="${key}" aria-label="${esc(t('remove'))}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>` : ''}</li>`;
}

function renderSaved() {
  const favs = store.getFavourites().filter(routeLabel);
  const recent = store.getRecent().filter(routeLabel);
  $('#fav-group').hidden = !favs.length;
  $('#recent-group').hidden = !recent.length;
  $('#saved-routes').hidden = !favs.length && !recent.length;
  $('#fav-list').innerHTML = favs.map((r) => routeChip(r, true)).join('');
  $('#recent-list').innerHTML = recent.map((r) => routeChip(r, false)).join('');
}

function renderQuick() {
  const ids = store.getRecentStations().filter((id) => state.graph.places.has(id));
  $('#quick-stations').hidden = !ids.length;
  $('#quick-list').innerHTML = ids.map((id) => {
    const place = state.graph.places.get(id);
    const colors = [...new Set(place.stations.map((s) => lineOf(stationOf(s).line).color))];
    return `<li><button type="button" class="qchip" data-place="${id}"><span class="qchip__dots" aria-hidden="true">${colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${esc(nameOf(place))}</button></li>`;
  }).join('');
}

function renderExamples() {
  $('#example-list').innerHTML = EXAMPLES
    .map(([from, to]) => ({ from, to }))
    .filter(routeLabel)
    .map((r) => routeChip(r, false)).join('');
}

// ---------------------------------------------------------------------------
// Legend and fares section
// ---------------------------------------------------------------------------
function renderLegend() {
  $('#legend').innerHTML = state.data.lines.map((l) => `<li>${pill(l)}</li>`).join('');
}

function sourceLinks(list) {
  return list.map((s) => {
    const url = typeof s === 'string' ? s : s.url;
    const label = typeof s === 'string' ? s.replace(/^https?:\/\/(www\.)?/, '') : s.label;
    return `<li><a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a></li>`;
  }).join('');
}

function renderFares() {
  const f = state.data.fares;
  const th = getLang() === 'th';
  const cards = Object.values(f.systems).map((s) => {
    const statuses = new Set(Object.values(s.status || {}));
    const tag = statuses.size === 1 && statuses.has('official')
      ? `<span class="tag tag--official">${ICON.check}${esc(t('officialTables'))}</span>`
      : statuses.has('official')
        ? `<span class="tag tag--estimate">${esc(t('partly'))}</span>`
        : `<span class="tag tag--estimate">${esc(t('estimate'))}</span>`;
    return `<article class="card fare-card">
      <h3><span class="fare-card__lines">${s.lines.map((l) => `<i style="background:${lineOf(l).color}"></i>`).join('')}</span>${esc(th ? s.name_th : s.name_en)}</h3>
      <div>${tag}</div>
      <p>${esc(th ? s.note_th || s.note : s.note)}</p>
      ${s.effective ? `<p class="muted">${esc(t('effectiveFrom', s.effective))}</p>` : ''}
      ${s.child ? `<p class="muted">${esc(th ? s.child.th : s.child.en)}${s.child.confirmed === false ? ` ${esc(t('childReported'))}` : ''}</p>` : ''}
      <div class="sources">${esc(t('sources'))}<ul>${sourceLinks(s.sources || [])}</ul></div>
    </article>`;
  }).join('');

  const cap = f.dailyCap ? [{ en: f.dailyCap.note, th: f.dailyCap.note_th }] : [];
  const notes = [...f.upcoming, ...f.notes, ...cap].map((n) => `<div class="card">${esc(th ? n.th : n.en)}${n.sources ? `<div class="sources"><ul>${sourceLinks(n.sources)}</ul></div>` : ''}</div>`).join('');

  $('#fares-inner').innerHTML = `
    <div class="section-head">
      <h2 id="fares-title">${esc(t('faresTitle'))}</h2>
      <p class="muted">${esc(t('faresLead'))}</p>
      <p class="checked">${ICON.check.replace('<svg', '<svg width="16" height="16"')}${esc(t('checkedOn', f.checked_on))}</p>
    </div>
    <div class="fare-grid">${cards}</div>
    <h3 class="fare__title" style="margin-top:24px">${esc(t('upcoming'))}</h3>
    <div class="fare-notes">${notes}</div>`;
}

// ---------------------------------------------------------------------------
// Station view
// ---------------------------------------------------------------------------
function currentStationId() {
  return new URLSearchParams(location.hash.slice(1)).get('station');
}

/** "Wikipedia (English)" etc., in the current language. */
function srcLabel(src) {
  const label = src.label || src.url.replace(/^https?:\/\//, '').split('/')[0];
  if (getLang() !== 'th') return label;
  return label.replace('Wikipedia (English)', 'วิกิพีเดีย (อังกฤษ)').replace('Wikipedia (Thai)', 'วิกิพีเดีย (ไทย)');
}

/** Platforms per line; without confirmed numbers, just the two directions. */
function platformsHtml(nodes) {
  return nodes.map((s) => {
    const line = lineOf(s.line);
    const plats = stationPlatforms(s);
    let body;
    if (plats.length) {
      body = `<ul class="plats__list">${plats.map((p) => {
        const dir = p.via ? t('towardsVia', stationName(p.towards), stationName(p.via)) : t('towards', stationName(p.towards));
        return `<li><span class="plat">${esc(platLabel(p.no))}</span><span>${esc(dir)}</span><span class="tl__sub">${esc(t('nextStation', stationName(p.next)))}</span></li>`;
      }).join('')}</ul>`;
      const srcs = s.platform_sources || [];
      if (srcs.length) {
        body += `<p class="plats__src">${esc(t('platformSource'))}: ${srcs.map((src) => `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(srcLabel(src))}</a>`).join(', ')}</p>`;
      }
    } else {
      // Neighbours on this line, each with the direction a train heads in.
      const nbrs = new Set();
      for (const path of line.paths) {
        path.forEach((id, i) => {
          if (id !== s.id) return;
          if (path[i - 1] && path[i - 1] !== s.id) nbrs.add(path[i - 1]);
          if (path[i + 1] && path[i + 1] !== s.id) nbrs.add(path[i + 1]);
        });
      }
      const dirs = [...nbrs].map((n) => {
        const d = terminusOf(state.graph, s.line, s.id, n);
        const dir = d.via ? t('towardsVia', stationName(d.towards), stationName(d.via)) : t('towards', stationName(d.towards));
        return `<li><span>${esc(cap(dir))}</span><span class="tl__sub">${esc(t('nextStation', stationName(n)))}</span></li>`;
      }).join('');
      body = `<ul class="plats__list">${dirs}</ul><p class="plats__src">${esc(t('platformsNone'))}</p>`;
    }
    return `<div class="plats__line"><div>${pill(line)} <span class="muted" style="font-size:13px">${esc(s.code)}</span></div>${body}</div>`;
  }).join('');
}

function renderStation(placeId) {
  const view = $('#view-station');
  const place = placeId && state.graph.places.get(placeId);
  if (!place) { go('#plan'); return; }
  const nodes = place.stations.map((id) => stationOf(id));
  const th = getLang() === 'th';

  const linesHtml = nodes.map((s) => {
    const line = lineOf(s.line);
    return `<li>${pill(line)}<span class="badge" style="background:${line.color};color:${line.text}">${esc(s.code)}</span><span class="muted">${esc(line.operator)}</span></li>`;
  }).join('');

  // Each connection once (Siam's Sukhumvit<->Silom change would otherwise
  // be listed from both sides).
  const seen = new Set();
  const changes = nodes.flatMap((s) => s.interchanges.map((ic) => ({ from: s, ic })))
    .filter(({ from, ic }) => {
      const key = [from.id, ic.to].sort().join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const changesHtml = changes.map(({ from, ic }) => {
    const other = stationOf(ic.to);
    const line = lineOf(other.line);
    return `<li>${pill(line)}<span>${esc(nameOf(other))}<br><span class="muted">${esc(ic.kind === 'walk' ? t('walkTransfer') : t('sameStation'))} · ${esc(t('min', ic.minutes))} (${esc(from.code)})</span></span></li>`;
  }).join('');

  const exits = nodes.flatMap((s) => s.exits);
  const uniqExits = exits.filter((e, i) => exits.findIndex((x) => x.en === e.en) === i);
  const exitsHtml = uniqExits.length
    ? `<ul class="station__list">${uniqExits.map((e) => `<li>${e.ref ? `<span class="ref">${th ? 'ทางออก' : 'Exit'} ${esc(e.ref)}</span>` : ''}<span>${esc(th ? e.th : e.en)}</span></li>`).join('')}</ul>`
    : `<p class="muted">${esc(t('noExits'))}</p>`;

  let cafesHtml = '';
  if (state.cafes) {
    const near = cafesNear(state.cafes, nodes, 6);
    cafesHtml = `<div class="card"><h2>${esc(t('nearbyCafes'))}</h2>${near.length ? `<ul class="cafe-grid">${cafeCards(near)}</ul>` : `<p class="muted">${esc(t('noCafes'))}</p>`}</div>`;
  }

  const stationAlerts = alertsFor({ lines: nodes.map((s) => s.line), stations: nodes.map((s) => s.id) });
  track('station', placeId);
  const first = nodes[0];
  const mapsQuery = encodeURIComponent(`${lineOf(first.line).short} ${first.name_en} station, Bangkok`);
  view.innerHTML = `
    <section class="station"><div class="wrap">
      <a class="btn btn--small station__back" href="#plan">&larr; ${esc(t('back'))}</a>
      <div class="station__head">
        <h1>${esc(nameOf(place))}</h1>
        <p class="station__alt">${esc(altNameOf(place))}</p>
        <div class="badges" style="margin-top:12px">${badgesHtml(place)}</div>
      </div>
      <div class="station__actions">
        <button type="button" class="btn btn--primary" data-act="from">${esc(t('routeFromHere'))}</button>
        <button type="button" class="btn" data-act="to">${esc(t('routeToHere'))}</button>
        <a class="btn" href="https://www.google.com/maps/search/?api=1&query=${mapsQuery}" target="_blank" rel="noopener">${esc(t('openMaps'))}</a>
        <a class="btn" href="https://stay-thailand.pages.dev/#st=${encodeURIComponent(first.id)}">${esc(t('hotelsNear'))}</a>
      </div>
      ${stationAlerts.length ? `<div class="route-alerts station__alerts" role="note"><p class="route-alerts__title">${esc(t('alertAtStation'))}</p>${stationAlerts.map(alertHtml).join('')}</div>` : ''}
      <div class="station__grid">
        <div class="card card--main"><h2>${esc(t('stationPlatforms'))}</h2><div class="plats">${platformsHtml(nodes)}</div></div>
        <div class="card"><h2>${esc(t('stationLines'))}</h2><ul class="station__lines">${linesHtml}</ul></div>
        ${changesHtml ? `<div class="card"><h2>${esc(t('stationChanges'))}</h2><ul class="station__lines">${changesHtml}</ul></div>` : ''}
        <div class="card"><h2>${esc(t('stationExits'))}</h2>${exitsHtml}</div>
        ${cafesHtml}
      </div>
      <p class="station__report"><button type="button" class="linkbtn" data-report>${esc(t('reportStation'))}</button></p>
    </div></section>`;
  $('[data-report]', view).addEventListener('click', () => openReport({
    about: nameOf(place),
    kind: 'station',
    context: { station: placeId, shown: [] },
    onDone: toast,
  }));

  $$('[data-act]', view).forEach((b) => b.addEventListener('click', () => {
    setEnd(b.dataset.act, placeId, true);
    go('#plan');
    if (state.from && state.to) planRoute();
    else $(b.dataset.act === 'from' ? '#to-input' : '#from-input').focus();
  }));
  document.title = `${nameOf(place)} - Metro Buddy`;
}

// ---------------------------------------------------------------------------
// Hash routing: #from=..&to=.. | #station=.. | #plan #network #fares
// ---------------------------------------------------------------------------
function go(hash) {
  if (location.hash === hash) readHash();
  else location.hash = hash;
}

function resolvePlace(value) {
  if (!value) return null;
  if (state.graph.places.has(value)) return value;
  if (/^(lm|pt):/.test(value)) return resolveEnd(state.graph, value) ? value : null;
  const st = state.graph.stations.get(value.toUpperCase());
  return st ? st.place : null;
}

function readHash() {
  const raw = location.hash.slice(1);
  const params = new URLSearchParams(raw);
  const mainView = $('#view-main');
  const stationView = $('#view-station');

  if (params.has('station')) {
    mainView.hidden = true;
    stationView.hidden = false;
    renderStation(resolvePlace(params.get('station')));
    window.scrollTo(0, 0);
    return;
  }
  document.title = 'Metro Buddy - Bangkok rail route finder';
  const wasStation = !stationView.hidden;
  stationView.hidden = true;
  mainView.hidden = false;

  if (params.has('from') || params.has('to')) {
    const from = resolvePlace(params.get('from'));
    const to = resolvePlace(params.get('to'));
    if (from) setEnd('from', from);
    if (to) setEnd('to', to);
    state.fromNode = params.get('fn') || null;
    state.toNode = params.get('tn') || null;
    if (from && to) planRoute({ fromHash: true });
    return;
  }
  if (raw && document.getElementById(raw)) {
    document.getElementById(raw).scrollIntoView();
  } else if (wasStation) {
    window.scrollTo(0, 0);
  }
}

// ---------------------------------------------------------------------------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}
