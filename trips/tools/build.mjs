// Build trips/data/trips.json from the two plain-text tables in this folder.
// Run: node trips/tools/build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const lines = (f) => readFileSync(join(here, f), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// Thai names for the stations people actually look for.
const TH = {
  'Bangkok (Krung Thep Aphiwat)': 'กรุงเทพอภิวัฒน์', 'Bangkok (Hua Lamphong)': 'หัวลำโพง', 'Thon Buri': 'ธนบุรี',
  'Don Mueang': 'ดอนเมือง', Rangsit: 'รังสิต', Ayutthaya: 'อยุธยา', 'Bang Pa-in': 'บางปะอิน', 'Ban Phachi Junction': 'ชุมทางบ้านภาชี',
  'Lop Buri 2 (Tha Wung)': 'ลพบุรี 2 (ท่าวุ้ง)', 'Ban Takhli': 'บ้านตาคลี', 'Nakhon Sawan': 'นครสวรรค์', 'Taphan Hin': 'ตะพานหิน', Phichit: 'พิจิตร',
  Phitsanulok: 'พิษณุโลก', Phichai: 'พิชัย', 'Nong Tom': 'หนองตม', Uttaradit: 'อุตรดิตถ์', 'Sila At': 'ศิลาอาสน์', 'Den Chai': 'เด่นชัย', 'Ban Pin': 'บ้านปิน',
  'Mae Mo': 'แม่เมาะ', 'Nakhon Lampang': 'นครลำปาง', 'Khun Tan': 'ขุนตาน', Lamphun: 'ลำพูน', 'Chiang Mai': 'เชียงใหม่', 'Pak Nam Pho': 'ปากน้ำโพ',
  Saraburi: 'สระบุรี', 'Kaeng Khoi Junction': 'ชุมทางแก่งคอย', 'Muak Lek': 'มวกเหล็ก', 'Pak Chong': 'ปากช่อง', Sikhiu: 'สีคิ้ว', 'Nakhon Ratchasima': 'นครราชสีมา',
  Chakkarat: 'จักราช', 'Lam Plai Mat': 'ลำปลายมาศ', 'Buri Ram': 'บุรีรัมย์', Krasang: 'กระสัง', Surin: 'สุรินทร์', Sikhoraphum: 'ศีขรภูมิ', 'Uthumphon Phisai': 'อุทุมพรพิสัย',
  'Si Sa Ket': 'ศรีสะเกษ', Kanthararom: 'กันทรารมย์', 'Ubon Ratchathani': 'อุบลราชธานี', 'Lam Narai': 'ลำนารายณ์', Chatturat: 'จัตุรัส', 'Bua Yai Junction': 'ชุมทางบัวใหญ่',
  'Muang Phon': 'เมืองพล', 'Ban Phai': 'บ้านไผ่', 'Khon Kaen': 'ขอนแก่น', 'Nam Phong': 'น้ำพอง', Kumphawapi: 'กุมภวาปี', 'Udon Thani': 'อุดรธานี', 'Nong Khai': 'หนองคาย',
  'Vientiane (Khamsavath)': 'เวียงจันทน์ (คำสะหวาด)', 'Bang Bamru': 'บางบำหรุ', 'Sala Ya': 'ศาลายา', 'Nakhon Pathom': 'นครปฐม', 'Ban Pong': 'บ้านโป่ง', Ratchaburi: 'ราชบุรี',
  Phetchaburi: 'เพชรบุรี', 'Cha-am': 'ชะอำ', 'Hua Hin': 'หัวหิน', 'Pran Buri': 'ปราณบุรี', 'Prachuap Khiri Khan': 'ประจวบคีรีขันธ์', 'Ban Krut': 'บ้านกรูด', 'Bang Saphan Yai': 'บางสะพานใหญ่',
  Chumphon: 'ชุมพร', 'Lang Suan': 'หลังสวน', Chaiya: 'ไชยา', 'Surat Thani': 'สุราษฎร์ธานี', 'Thung Song Junction': 'ชุมทางทุ่งสง', 'Nakhon Si Thammarat': 'นครศรีธรรมราช',
  'Huai Yot': 'ห้วยยอด', Trang: 'ตรัง', Kantang: 'กันตัง', Phatthalung: 'พัทลุง', 'Hat Yai Junction': 'ชุมทางหาดใหญ่', 'Padang Besar': 'ปาดังเบซาร์', Pattani: 'ปัตตานี',
  Yala: 'ยะลา', 'Tanyong Mat': 'ตันหยงมัส', 'Su-Ngai Kolok': 'สุไหงโก-ลก', 'Nong Pla Duk Junction': 'ชุมทางหนองปลาดุก', Kanchanaburi: 'กาญจนบุรี', 'Wang Pho': 'วังโพ', 'Nam Tok': 'น้ำตก',
  'Chuck Samet': 'จุกเสม็ด', Pattaya: 'พัทยา', 'Si Racha Junction': 'ชุมทางศรีราชา', 'Chon Buri': 'ชลบุรี', 'Chachoengsao Junction': 'ชุมทางฉะเชิงเทรา',
};

const provinces = lines('provinces.txt').map((l) => {
  const [id, en, th, region, lat, lng, km, terminal, stations, via] = l.split('|');
  const [viaStation, viaKm] = via ? via.split('>') : [];
  return {
    id, name_en: en, name_th: th, region, lat: +lat, lng: +lng, km: +km, terminal,
    stations: stations ? stations.split(';') : [],
    via: viaStation ? { station: viaStation, km: +viaKm } : null,
  };
});

const stationProvince = {};
for (const p of provinces) for (const s of p.stations) stationProvince[s] = p.id;

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const trains = lines('trains.txt').map((l) => {
  const [no, type, days, stops] = l.split('|');
  let dayOffset = 0;
  let prev = -1;
  const list = stops.split(';').map((s) => {
    const i = s.lastIndexOf('=');
    const name = s.slice(0, i);
    let t = toMin(s.slice(i + 1));
    if (prev >= 0 && t < prev) dayOffset += 1440; // passed midnight
    prev = t;
    t += dayOffset;
    return [name, t];
  });
  return { no: +no, type, days, stops: list };
});

// Every station named in a train, with its province (if it is one people pick).
const stationNames = [...new Set(trains.flatMap((t) => t.stops.map(([n]) => n)))];
const stations = Object.fromEntries(stationNames.map((n) => [n, { th: TH[n] || '', province: stationProvince[n] || null }]));

const missing = provinces.flatMap((p) => [...p.stations, ...(p.via ? [p.via.station] : [])]).filter((s) => !stationNames.includes(s));
if (missing.length) console.warn('Stations named in provinces.txt but on no train:', [...new Set(missing)].join(', '));

const out = {
  meta: {
    checked: '2026-12-09',
    trainsSource: { label: 'SRT timetable via rail-thailand.pages.dev (updated 6 Jan 2026)', url: 'https://rail-thailand.pages.dev/trains' },
    faresSource: { label: 'Bangkok-Chiang Mai fares, train36.com', url: 'https://www.train36.com/bangkok-to-chiang-mai-train.html' },
    busSource: { label: 'Transport Co. (BKS) route and fare notices, 2025', url: 'https://www.transport.co.th' },
  },
  provinces, stations, trains,
};
mkdirSync(join(here, '..', 'data'), { recursive: true });
out.cafes = JSON.parse(readFileSync(join(here, 'cafes.json'), 'utf8')).cafes;
writeFileSync(join(here, '..', 'data', 'trips.json'), JSON.stringify(out));
console.log(`${provinces.length} provinces, ${trains.length} trains, ${stationNames.length} stations`);
