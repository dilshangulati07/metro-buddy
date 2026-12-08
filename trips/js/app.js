// app.js - Metro Buddy Trips: UI for plan.js.
import { plan, fmtTime, fmtDur, nextDay, straightKm } from './plan.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STR = {
  en: {
    navMetro: 'Bangkok metro', navTrips: 'Trips', langSwitch: 'ภาษาไทย', swap: 'Swap from and to',
    title: 'Thailand by train and bus',
    lead: 'Pick any two of the 77 provinces. See every train with its times, the night trains and sleepers, and the bus from the right Bangkok terminal.',
    from: 'From', to: 'To', go: 'Show trains and buses', popular: 'Popular trips', pickTwo: 'Pick two different provinces.',
    regions: { central: 'Bangkok and central', north: 'North', northeast: 'Northeast (Isan)', east: 'East', west: 'West', south: 'South' },
    straight: (km) => `${km} km apart in a straight line`,
    all: 'All', trains: 'Trains', buses: 'Buses',
    train: 'Train', bus: 'Bus', night: 'Night train', trainBus: 'Train + bus',
    types: { 'Special Exp.': 'Special Express', Express: 'Express', Rapid: 'Rapid', Ordinary: 'Ordinary' },
    trainNo: (n) => `Train ${n}`, nextDay: '+1',
    classes: { sleep1: '1st class sleeper', sleep2: '2nd class sleeper', seat2ac: '2nd class seat, air-con', seat2fan: '2nd class seat, fan', seat3: '3rd class seat', bus1: '1st class bus', busVip: 'VIP bus (24 seats)' },
    about: 'about', baht: (n) => `${n.toLocaleString('en')} ฿`,
    stops: (n) => `All ${n} stops`, bookTrain: 'Book on SRT D-Ticket', bookBus: 'Transport Co. (BKS) tickets',
    busThen: (from, to, d, f) => `Then a bus from ${from} to ${to}: about ${d}, about ${f}.`,
    busFirst: (from, to, d, f) => `First a bus from ${from} to ${to}: about ${d}, about ${f}.`,
    busFromTerminal: (t) => `From ${t}. Several buses a day, most long routes also run overnight.`,
    busRegional: 'Direct buses run between most nearby provinces. Times and fares are estimates from the road distance.',
    howToTerminal: (t) => `How to get to ${t}`,
    viaBangkok: (a, b, d) => `No direct train or bus. Go via Bangkok: ${a}, then ${b}. About ${d} in total, plus the change.`,
    viaLeg: (p, d) => `bus to ${p} (about ${d})`,
    cityNote: 'This is inside the Bangkok area: the Red and Purple lines and city buses are quicker. Plan it on Metro Buddy.',
    openMetro: 'Open Metro Buddy', none: 'No train or bus found for this pair. Try a nearby province.',
    cafesTitle: (p) => `Cafés in ${p}`, cafesLink: 'See the must-go cafés on Kafé Thailand', cafesIntro: 'Must-go cafés picked by Kafé Thailand (tap for Google Maps):', cafesSoon: (p) => `Café picks for ${p} are coming to Kafé.`,
    departs: 'Departs', arrives: 'Arrives',
    terminals: {
      mochit: ['Mo Chit 2 (Chatuchak)', 'Buses to the North and Northeast, and to Sa Kaeo, Prachinburi and Chachoengsao. About 2 km from BTS Mo Chit and MRT Chatuchak Park: take a taxi or bus.'],
      ekkamai: ['Eastern (Ekkamai)', 'Buses to Pattaya, Rayong, Chanthaburi and Trat. Right next to BTS Ekkamai.'],
      south: ['Southern (Sai Tai Mai)', 'Buses to the West and South: Kanchanaburi, Hua Hin, Phuket, Krabi, Hat Yai. In Taling Chan, about 5 km from the nearest rail station: take a taxi.'],
    },
    termShort: { mochit: 'Mo Chit 2 bus terminal', ekkamai: 'Ekkamai bus terminal', south: 'Southern bus terminal (Sai Tai Mai)' },
    aboutTitle: 'Where the numbers come from',
    aboutTrains: 'Train times are the State Railway of Thailand timetable. Long-distance trains leave Bangkok from Krung Thep Aphiwat (Bang Sue); the Kanchanaburi line leaves from Thon Buri and the eastern line from Hua Lamphong.',
    aboutFares: 'Fares marked "about" are worked out from distance, checked against published SRT and Transport Co. (BKS) fares. Check the price when you book.',
    termTitle: 'Bangkok bus terminals',
  },
  th: {
    navMetro: 'รถไฟฟ้ากรุงเทพ', navTrips: 'เที่ยวต่างจังหวัด', langSwitch: 'English', swap: 'สลับต้นทางและปลายทาง',
    title: 'เที่ยวทั่วไทยด้วยรถไฟและรถทัวร์',
    lead: 'เลือก 2 จังหวัดจากทั้งหมด 77 จังหวัด ดูรถไฟทุกขบวนพร้อมเวลา รถไฟกลางคืนและตู้นอน และรถทัวร์จากสถานีขนส่งที่ถูกต้องในกรุงเทพฯ',
    from: 'ต้นทาง', to: 'ปลายทาง', go: 'ดูรถไฟและรถทัวร์', popular: 'เส้นทางยอดนิยม', pickTwo: 'เลือก 2 จังหวัดที่ต่างกัน',
    regions: { central: 'กรุงเทพฯ และภาคกลาง', north: 'ภาคเหนือ', northeast: 'ภาคอีสาน', east: 'ภาคตะวันออก', west: 'ภาคตะวันตก', south: 'ภาคใต้' },
    straight: (km) => `ห่างกันประมาณ ${km} กม. (เส้นตรง)`,
    all: 'ทั้งหมด', trains: 'รถไฟ', buses: 'รถทัวร์',
    train: 'รถไฟ', bus: 'รถทัวร์', night: 'รถไฟกลางคืน', trainBus: 'รถไฟ + รถทัวร์',
    types: { 'Special Exp.': 'ด่วนพิเศษ', Express: 'ด่วน', Rapid: 'เร็ว', Ordinary: 'ธรรมดา' },
    trainNo: (n) => `ขบวน ${n}`, nextDay: '+1',
    classes: { sleep1: 'ตู้นอนชั้น 1', sleep2: 'ตู้นอนชั้น 2', seat2ac: 'ชั้น 2 นั่ง ปรับอากาศ', seat2fan: 'ชั้น 2 นั่ง พัดลม', seat3: 'ชั้น 3', bus1: 'รถ ป.1', busVip: 'รถ VIP 24 ที่นั่ง' },
    about: 'ประมาณ', baht: (n) => `${n.toLocaleString('th')} บาท`,
    stops: (n) => `ทุกสถานี (${n})`, bookTrain: 'จองตั๋ว รฟท. (D-Ticket)', bookBus: 'ตั๋ว บขส.',
    busThen: (from, to, d, f) => `แล้วต่อรถทัวร์จาก${from}ไป${to} ประมาณ ${d} ราคาประมาณ ${f}`,
    busFirst: (from, to, d, f) => `นั่งรถทัวร์จาก${from}ไป${to}ก่อน ประมาณ ${d} ราคาประมาณ ${f}`,
    busFromTerminal: (t) => `ออกจาก${t} มีหลายเที่ยวต่อวัน เส้นทางไกลส่วนใหญ่มีรอบกลางคืน`,
    busRegional: 'ระหว่างจังหวัดใกล้เคียงส่วนใหญ่มีรถทัวร์วิ่งตรง เวลาและราคาประมาณจากระยะทาง',
    howToTerminal: (t) => `วิธีไป${t}`,
    viaBangkok: (a, b, d) => `ไม่มีรถไฟหรือรถทัวร์ตรง เดินทางผ่านกรุงเทพฯ: ${a} แล้ว ${b} รวมประมาณ ${d} ไม่รวมเวลาต่อรถ`,
    viaLeg: (p, d) => `รถทัวร์ไป${p} (ประมาณ ${d})`,
    cityNote: 'อยู่ในเขตกรุงเทพฯ และปริมณฑล รถไฟฟ้าสายสีแดง สีม่วง และรถเมล์จะเร็วกว่า วางแผนได้ที่ Metro Buddy',
    openMetro: 'เปิด Metro Buddy', none: 'ไม่พบรถไฟหรือรถทัวร์สำหรับเส้นทางนี้ ลองจังหวัดใกล้เคียง',
    cafesTitle: (p) => `คาเฟ่ใน${p}`, cafesLink: 'ดูคาเฟ่ห้ามพลาดบน Kafé Thailand', cafesIntro: 'คาเฟ่ห้ามพลาดที่ Kafé Thailand คัดมา (แตะเพื่อเปิด Google Maps):', cafesSoon: (p) => `คาเฟ่แนะนำใน${p} กำลังจะมาบน Kafé`,
    departs: 'ออก', arrives: 'ถึง',
    terminals: {
      mochit: ['หมอชิต 2 (จตุจักร)', 'รถไปภาคเหนือ ภาคอีสาน และสระแก้ว ปราจีนบุรี ฉะเชิงเทรา ห่างจาก BTS หมอชิต และ MRT สวนจตุจักร ประมาณ 2 กม. นั่งแท็กซี่หรือรถเมล์'],
      ekkamai: ['สถานีขนส่งเอกมัย (ตะวันออก)', 'รถไปพัทยา ระยอง จันทบุรี ตราด อยู่ติด BTS เอกมัย'],
      south: ['สายใต้ใหม่', 'รถไปภาคตะวันตกและภาคใต้ เช่น กาญจนบุรี หัวหิน ภูเก็ต กระบี่ หาดใหญ่ อยู่ตลิ่งชัน ห่างสถานีรถไฟใกล้สุดประมาณ 5 กม. นั่งแท็กซี่'],
    },
    termShort: { mochit: 'ขนส่งหมอชิต 2', ekkamai: 'ขนส่งเอกมัย', south: 'ขนส่งสายใต้ใหม่' },
    aboutTitle: 'ข้อมูลมาจากไหน',
    aboutTrains: 'เวลารถไฟมาจากตารางเดินรถของการรถไฟแห่งประเทศไทย รถไฟทางไกลออกจากสถานีกลางกรุงเทพอภิวัฒน์ (บางซื่อ) สายกาญจนบุรีออกจากสถานีธนบุรี และสายตะวันออกออกจากหัวลำโพง',
    aboutFares: 'ราคาที่ระบุ "ประมาณ" คำนวณจากระยะทาง และเทียบกับราคาที่ รฟท. และ บขส. ประกาศ โปรดตรวจสอบราคาตอนจองอีกครั้ง',
    termTitle: 'สถานีขนส่งในกรุงเทพฯ',
  },
};

// Where to plan the trip to a terminal or station on Metro Buddy.
const METRO = {
  mochit: '/#to=pt:13.81240,100.54800,Mo%20Chit%202%20Bus%20Terminal',
  ekkamai: '/#to=ekkamai',
  'Bangkok (Krung Thep Aphiwat)': '/#to=krung-thep-aphiwat',
  'Bangkok (Hua Lamphong)': '/#to=hua-lamphong',
  'Don Mueang': '/#to=don-mueang',
};
// Provinces that have café picks on Kafé (kept in step with the Kafé site).
const KAFE = 'https://kafe-bangkok.pages.dev';
const KAFE_CITIES = {
  bangkok: '', 'chiang-mai': 'chiang-mai', 'chiang-rai': 'chiang-rai', phuket: 'phuket',
  krabi: 'krabi', 'prachuap-khiri-khan': 'hua-hin', chonburi: 'pattaya',
};

const POPULAR = [
  ['bangkok', 'chiang-mai'], ['bangkok', 'phuket'], ['bangkok', 'prachuap-khiri-khan'], ['bangkok', 'chonburi'],
  ['bangkok', 'nong-khai'], ['bangkok', 'songkhla'], ['bangkok', 'kanchanaburi'], ['chiang-mai', 'chiang-rai'],
];

let lang = 'en';
let data = null;
let filter = 'all';
const t = (k) => STR[lang][k];
const pname = (p) => (lang === 'th' ? p.name_th : p.name_en);
const sname = (n) => (lang === 'th' && data.stations[n]?.th) || n;

function store(key, value) { try { localStorage.setItem(`metrobuddy.${key}`, JSON.stringify(value)); } catch { /* ignore */ } }
function load(key, fallback) { try { const v = localStorage.getItem(`metrobuddy.${key}`); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }

init();

async function init() {
  lang = load('lang', null) || ((navigator.language || '').toLowerCase().startsWith('th') ? 'th' : 'en');
  try {
    data = await (await fetch('/trips/data/trips.json')).json();
  } catch {
    $('#status').textContent = 'Could not load the timetable. Please reload.';
    return;
  }
  applyLang();
  $('#trip-form').addEventListener('submit', (e) => { e.preventDefault(); go(); });
  $('#swap').addEventListener('click', () => { const a = $('#from').value; $('#from').value = $('#to').value; $('#to').value = a; go(); });
  $('#popular').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pair]');
    if (!b) return;
    const [a, c] = b.dataset.pair.split('|');
    $('#from').value = a; $('#to').value = c; go();
  });
  $('#lang-toggle').addEventListener('click', () => { lang = lang === 'en' ? 'th' : 'en'; store('lang', lang); applyLang(); if (!$('#result').hidden) render(); });
  window.addEventListener('hashchange', readHash);
  readHash();
}

function applyLang() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach((n) => { const v = t(n.dataset.i18n); if (typeof v === 'string') n.textContent = v; });
  $$('[data-i18n-aria]').forEach((n) => n.setAttribute('aria-label', t(n.dataset.i18nAria)));
  $('#lang-toggle').textContent = t('langSwitch');
  $('#lang-toggle').lang = lang === 'en' ? 'th' : 'en';
  const keep = [$('#from').value || 'bangkok', $('#to').value || 'chiang-mai'];
  for (const [i, sel] of [$('#from'), $('#to')].entries()) {
    sel.innerHTML = Object.keys(STR.en.regions).map((r) => `<optgroup label="${esc(t('regions')[r])}">${
      data.provinces.filter((p) => p.region === r).sort((a, b) => (a.id === 'bangkok' ? -1 : b.id === 'bangkok' ? 1 : pname(a).localeCompare(pname(b), lang)))
        .map((p) => `<option value="${p.id}">${esc(pname(p))}</option>`).join('')}</optgroup>`).join('');
    sel.value = keep[i];
  }
  const byId = new Map(data.provinces.map((p) => [p.id, p]));
  $('#popular').innerHTML = POPULAR.map(([a, b]) => `<li><button type="button" data-pair="${a}|${b}">${esc(pname(byId.get(a)))} → ${esc(pname(byId.get(b)))}</button></li>`).join('');
  $('#terminals').innerHTML = Object.entries(t('terminals')).map(([k, [name, text]]) => `<li><b>${esc(name)}</b><span>${esc(text)}</span>${METRO[k] ? ` <a href="${METRO[k]}">${esc(t('howToTerminal')(name))}</a>` : ''}</li>`).join('');
  const m = data.meta;
  $('#sources').innerHTML = [m.trainsSource, m.faresSource, m.busSource].map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a></li>`).join('') + `<li>Checked ${esc(m.checked)}</li>`;
}

function go() {
  const from = $('#from').value;
  const to = $('#to').value;
  if (!from || !to || from === to) { $('#status').textContent = t('pickTwo'); return; }
  $('#status').textContent = '';
  const hash = `#from=${from}&to=${to}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  filter = 'all';
  render();
  $('#result').scrollIntoView({ block: 'start' });
}

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('from') && p.get('to')) {
    $('#from').value = p.get('from');
    $('#to').value = p.get('to');
    if ($('#from').value && $('#to').value) render();
  }
}

const ICON_BUS = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="3" width="13" height="11.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 9h13M6.5 17v-2.5M13.5 17v-2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const ICON_INFO = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v4.5M10 6.4v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

const money = (n) => `<span class="fares__v"><small>${esc(t('about'))}</small>${esc(t('baht')(n))}</span>`;
const fareList = (fares) => `<ul class="fares">${fares.map((f) => `<li><span class="fares__k">${esc(t('classes')[f.cls])}</span>${money(f.amount)}</li>`).join('')}</ul>`;

function trainCard(o) {
  const { leg } = o;
  const tr = leg.train;
  const plus = nextDay(leg);
  const stops = tr.stops.map(([n, m], i) => {
    const on = n === leg.from || n === leg.to;
    return `<li class="${on ? 'is-leg' : ''}"><b>${fmtTime(m)}</b> ${esc(sname(n))}</li>`;
  }).join('');
  const busNote = (b, first) => {
    if (!b) return '';
    const p = first ? o.fromP : o.toP;
    const st = sname(first ? leg.from : leg.to);
    const txt = first ? t('busFirst')(pname(p), st, fmtDur(b.minutes), t('baht')(b.fares[0].amount)) : t('busThen')(st, pname(p), fmtDur(b.minutes), t('baht')(b.fares[0].amount));
    return `<p class="leg-note">${ICON_BUS}<span>${esc(txt)}</span></p>`;
  };
  const metroFrom = METRO[leg.from] ? `<a class="btn" href="${METRO[leg.from]}">${esc(t('howToTerminal')(sname(leg.from)))}</a>` : '';
  return `<li class="card opt" data-kind="train">
    <div class="opt__head">
      <span class="tag tag--train">${esc(o.kind === 'train+bus' ? t('trainBus') : t('train'))}</span>
      ${o.overnight ? `<span class="tag tag--night">${esc(t('night'))}</span>` : ''}
      <span class="opt__no">${esc(t('trainNo')(tr.no))} · ${esc(t('types')[tr.type] || tr.type)}</span>
    </div>
    ${busNote(o.busBefore, true)}
    <div class="times">
      <div class="times__end"><div class="times__t">${fmtTime(leg.dep)}</div><div class="times__s">${esc(sname(leg.from))}</div></div>
      <div class="times__mid">${esc(fmtDur(leg.minutes))}</div>
      <div class="times__end times__end--to"><div class="times__t">${fmtTime(leg.arr)}${plus ? `<sup>${esc(t('nextDay'))}</sup>` : ''}</div><div class="times__s">${esc(sname(leg.to))}</div></div>
    </div>
    ${busNote(o.busAfter, false)}
    ${fareList(o.fares)}
    <details class="stops-list"><summary>${esc(t('stops')(tr.stops.length))}</summary><ol>${stops}</ol></details>
    <div class="opt__actions"><a class="btn btn--primary" href="https://dticket.railway.co.th/" rel="noopener" target="_blank">${esc(t('bookTrain'))}</a>${metroFrom}</div>
  </li>`;
}

function busCard(o, res) {
  const termName = o.terminal ? t('termShort')[o.terminal] : null;
  const metro = o.terminal && METRO[o.terminal] ? `<a class="btn" href="${METRO[o.terminal]}">${esc(t('howToTerminal')(termName))}</a>` : '';
  const note = o.regional ? t('busRegional') : t('busFromTerminal')(termName);
  return `<li class="card opt" data-kind="bus">
    <div class="opt__head"><span class="tag tag--bus">${esc(t('bus'))}</span><span class="opt__no">${esc(pname(res.from))} → ${esc(pname(res.to))} · ${o.km} km</span></div>
    <div class="times"><div class="times__end"><div class="times__t">${esc(fmtDur(o.minutes))}</div></div></div>
    <p class="leg-note">${ICON_INFO}<span>${esc(note)}</span></p>
    ${fareList(o.fares)}
    <div class="opt__actions"><a class="btn btn--primary" href="https://www.transport.co.th/" rel="noopener" target="_blank">${esc(t('bookBus'))}</a>${metro}</div>
  </li>`;
}

function viaCard(o) {
  const txt = t('viaBangkok')(t('viaLeg')(lang === 'th' ? 'กรุงเทพฯ' : 'Bangkok', fmtDur(o.first.minutes)), t('viaLeg')(pname(o.second.province), fmtDur(o.second.minutes)), fmtDur(o.minutes));
  return `<li class="card opt" data-kind="bus">
    <div class="opt__head"><span class="tag tag--bus">${esc(t('bus'))}</span></div>
    <p class="leg-note">${ICON_INFO}<span>${esc(txt)}</span></p>
    ${fareList(o.fares)}
  </li>`;
}

function render() {
  const res = plan(data, $('#from').value, $('#to').value);
  const box = $('#result-inner');
  $('#result').hidden = false;
  if (!res) { box.innerHTML = `<div class="card trip-empty">${esc(t('pickTwo'))}</div>`; return; }
  for (const o of res.options) { o.fromP = res.from; o.toP = res.to; }
  const nTrain = res.options.filter((o) => o.kind.startsWith('train')).length;
  const nBus = res.options.length - nTrain;
  const shown = res.options.filter((o) => filter === 'all' || (filter === 'train' ? o.kind.startsWith('train') : !o.kind.startsWith('train')));
  const cityCard = () => `<li class="card opt"><p class="leg-note">${ICON_INFO}<span>${esc(t('cityNote'))}</span></p><div class="opt__actions"><a class="btn btn--primary" href="/">${esc(t('openMetro'))}</a></div></li>`;
  const cards = shown.map((o) => (o.kind.startsWith('train') ? trainCard(o) : o.kind === 'bus' ? busCard(o, res) : o.kind === 'city' ? cityCard() : viaCard(o))).join('');
  const zone = KAFE_CITIES[res.to.id];
  const kafe = zone !== undefined
    ? `<a class="btn btn--primary" href="${KAFE}/${zone ? `#z=${zone}` : ''}" rel="noopener">${esc(t('cafesLink'))}</a>`
    : `<p>${esc(t('cafesSoon')(pname(res.to)))}</p>`;
  const picks = (data.cafes?.[res.to.id] || [])
    .map(([name, area, lat, lng, url]) => ({ name, area, url, km: straightKm(res.to, { lat, lng }) }))
    .sort((a, b) => a.km - b.km).slice(0, 6);
  const pickList = picks.length
    ? `<p>${esc(t('cafesIntro'))}</p><ul class="cafe-picks">${picks.map((c) => `<li><a href="${esc(c.url)}" rel="noopener" target="_blank">${esc(c.name)}</a><span>${esc(c.area)}</span></li>`).join('')}</ul>`
    : '';
  box.innerHTML = `
    <div class="trip-sum"><h2>${esc(pname(res.from))} → ${esc(pname(res.to))}</h2><p>${esc(t('straight')(res.straightKm))}</p></div>
    ${res.city && !res.options.some((o) => o.kind === 'city') ? `<p class="leg-note card" style="margin-bottom:14px">${ICON_INFO}<span>${esc(t('cityNote'))} <a href="/">${esc(t('openMetro'))}</a></span></p>` : ''}
    ${nTrain && nBus ? `<div class="filters" role="group">${[['all', t('all')], ['train', `${t('trains')} (${nTrain})`], ['bus', `${t('buses')} (${nBus})`]].map(([k, l]) => `<button type="button" data-filter="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join('')}</div>` : ''}
    ${cards ? `<ol class="opts">${cards}</ol>` : `<div class="card trip-empty">${esc(t('none'))}</div>`}
    <div class="card trip-cafes"><h3>${esc(t('cafesTitle')(pname(res.to)))}</h3>${pickList}${kafe}</div>`;
  $$('[data-filter]', box).forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; render(); }));
  document.title = `${pname(res.from)} → ${pname(res.to)} · Metro Buddy Trips`;
}
