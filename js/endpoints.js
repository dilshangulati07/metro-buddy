// endpoints.js - what a person can pick as From or To.
//
//   "siam"                     a station place (all its platforms count)
//   "lm:terminal-21"           a landmark from data/landmarks.json
//   "pt:13.7379,100.5604,Name" a spot found with the live map search
//
// A landmark or spot is not on the network, so it becomes the nearest few
// station nodes, each with the minutes it takes to walk there. The route
// finder then picks the station that gives the quickest whole trip.

import { distanceKm } from './geo.js';

const WALK_M_PER_MIN = 75; // an unhurried pace on Bangkok pavements
const DETOUR = 1.3; // streets are not straight lines
const MAX_KM = 1.6; // further than this and a taxi makes more sense
const MAX_NODES = 6;
// Further than MAX_KM: take a taxi or motorbike taxi to one of the nearest
// stations instead of refusing the trip (e.g. the Southern Bus Terminal).
const TAXI_MAX_KM = 25;
const TAXI_KMH = 22; // Bangkok traffic, door to door
const TAXI_WAIT = 4; // minutes to get a ride

export function taxiMinutes(km) {
  return Math.round(TAXI_WAIT + ((km * DETOUR) / TAXI_KMH) * 60);
}

/** The nearest stations by taxi, for spots with nothing in walking distance. */
export function taxiNodes(point, stations) {
  return [...stations.values()]
    .map((s) => ({ id: s.id, km: distanceKm(point, s) }))
    .filter((n) => n.km <= TAXI_MAX_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, 4)
    .map((n) => ({ ...n, minutes: taxiMinutes(n.km), taxi: true }));
}

let landmarks = [];
const byId = new Map();

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Use the rows of data/landmarks.json (also called by the tests). */
export function setLandmarks(data) {
  landmarks = data.places.map(([name_en, name_th, lat, lng, kind, aliases]) => ({
    id: `lm:${slug(name_en)}`, name_en, name_th: name_th || name_en, lat, lng, kind,
    aliases: aliases ? String(aliases).split(';') : [],
  }));
  byId.clear();
  landmarks.forEach((l) => byId.set(l.id, l));
  return landmarks;
}

export async function loadLandmarks() {
  try {
    const res = await fetch('/data/landmarks.json');
    return res.ok ? setLandmarks(await res.json()) : [];
  } catch {
    return [];
  }
}

export const getLandmarks = () => landmarks;

export function walkMinutes(km) {
  return Math.max(1, Math.round((km * 1000 * DETOUR) / WALK_M_PER_MIN));
}

/** Station nodes near a point, nearest first: [{ id, km, minutes }]. */
export function nearbyNodes(point, stations) {
  return [...stations.values()]
    .map((s) => ({ id: s.id, km: distanceKm(point, s) }))
    .filter((n) => n.km <= MAX_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, MAX_NODES)
    .map((n) => ({ ...n, minutes: walkMinutes(n.km) }));
}

/** Parse "pt:lat,lng,Name" into a spot. */
function spotOf(id) {
  const [lat, lng, ...rest] = id.slice(3).split(',');
  const name = decodeURIComponent(rest.join(',') || '').trim();
  if (!Number.isFinite(+lat) || !Number.isFinite(+lng)) return null;
  return { id, name_en: name || `${(+lat).toFixed(4)}, ${(+lng).toFixed(4)}`, name_th: name, lat: +lat, lng: +lng, kind: 'spot', aliases: [] };
}

export function spotId(lat, lng, name) {
  return `pt:${(+lat).toFixed(5)},${(+lng).toFixed(5)},${encodeURIComponent(name.slice(0, 80))}`;
}

/**
 * Everything the app needs about one end of a trip:
 *   { id, kind: 'place'|'landmark'|'spot', name_en, name_th, place, nodes: Map, near }
 * `place` is the station place used for the map, cafés and station info.
 * `forceNode` restricts the trip to one station node (the BTS / MRT choice).
 */
export function resolveEnd(graph, id, forceNode = null) {
  if (!id) return null;
  if (graph.places.has(id)) {
    const place = graph.places.get(id);
    const all = place.stations;
    const use = forceNode && all.includes(forceNode) ? [forceNode] : all;
    return {
      id, kind: 'place', name_en: place.name_en, name_th: place.name_th, place: id,
      nodes: new Map(use.map((n) => [n, 0])), strict: use.length < all.length,
      options: all.map((n) => ({ id: n, minutes: 0 })),
    };
  }
  const spot = id.startsWith('lm:') ? byId.get(id) : id.startsWith('pt:') ? spotOf(id) : null;
  if (!spot) return null;
  const walkable = nearbyNodes(spot, graph.stations);
  const near = walkable.length ? walkable : taxiNodes(spot, graph.stations);
  if (!near.length) return { ...spot, kind: spot.kind === 'spot' ? 'spot' : 'landmark', far: true, nodes: new Map(), options: [] };
  const taxi = !walkable.length;
  const use = forceNode ? near.filter((n) => n.id === forceNode) : near;
  const chosen = use.length ? use : near;
  return {
    ...spot,
    kind: id.startsWith('lm:') ? 'landmark' : 'spot',
    place: graph.stations.get(chosen[0].id).place,
    nodes: new Map(chosen.map((n) => [n.id, n.minutes])),
    strict: chosen.length < near.length,
    options: near,
    taxi,
  };
}

/** Search landmarks by English, Thai or alias. Returns [{ landmark, score }]. */
export function searchLandmarks(q, norm) {
  if (!q) return [];
  const out = [];
  for (const l of landmarks) {
    const terms = [l.name_en, l.name_th, ...l.aliases].map(norm);
    let score = 0;
    // A landmark's own name beats a station that only lists it as an alias
    // ("Terminal 21" is an alias of Asok), but never a station's real name.
    if (terms.some((t) => t === q)) score = 78;
    else if (terms.some((t) => t.startsWith(q))) score = 65;
    else if (q.length >= 3 && terms.some((t) => t.includes(q))) score = 35;
    if (score) out.push({ landmark: l, score: score - l.name_en.length / 100 });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Live map search with OpenStreetMap's Nominatim (only when the person asks:
 * Nominatim's rules forbid search-as-you-type). Limited to Greater Bangkok.
 */
export async function searchMap(query, lang) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({
    q: query, format: 'jsonv2', limit: '6', countrycodes: 'th', bounded: '1',
    viewbox: '100.30,14.05,100.95,13.55', 'accept-language': lang === 'th' ? 'th,en' : 'en,th',
  }).toString();
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(String(res.status));
  const list = await res.json();
  return list.map((r) => ({
    name: (r.name || r.display_name.split(',')[0]).trim(),
    detail: r.display_name.split(',').slice(1, 3).join(',').trim(),
    lat: +r.lat, lng: +r.lon,
  }));
}
