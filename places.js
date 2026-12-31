// Finds places and works out what is known about each one. No page code here, so it can be tested in Node.
(function (root) {
  // Free Overpass servers that allow use by apps (checked December 2026). The main overpass-api.de server
  // discourages app use, so it is left out. dresel.systems keeps one database per continent.
  const REGIONS = [ // path, then south, west, north, east; boxes overlap on purpose
    ['api-na', 14, -180, 84, -50], ['api-ca', 7, -93, 27, -59], ['api-sa', -56, -93, 13, -34], ['api', 34, -32, 82, 45],
    ['api-as', -11, 25, 82, 180], ['api-af', -47, -26, 38, 64], ['api-oc', -56, 110, 29, 180], ['api-oc', -56, -180, 29, -125]];
  const servers = here => [
    ...REGIONS.filter(([, s, w, n, e]) => here.lat >= s && here.lat <= n && here.lon >= w && here.lon <= e).map(([path]) => `https://ovp.dresel.systems/${path}/interpreter`),
    'https://overpass.private.coffee/api/interpreter'];
  // Metres to search for each kind; widened only for a kind that has no result yet. Places where you buy
  // something are so common in cities that they start closer in, which keeps the answer small.
  const STEPS = [{ free: 1500, buy: 600 }, { free: 7000, buy: 3000 }, { free: 30000, buy: 30000 }];
  const FREE = '^(toilets|library)$', BUY = '^(bar|pub|biergarten|cafe|fast_food)$';
  const TYPES = { library: 'Library', bar: 'Bar', pub: 'Pub', biergarten: 'Beer garden', cafe: 'Café', fast_food: 'Fast food' };
  const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  function distance(a, b) {
    const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lon - a.lon) * r / 2);
    return 12742000 * Math.asin(Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y));
  }

  // true = open, false = closed, null = can't tell. Anything outside the common formats is null, never a guess.
  function isOpen(text, now) {
    if (!text) return null;
    if (text.trim() === '24/7') return true;
    const week = Array.from({ length: 7 }, () => []);
    // "Mo-We 12:00-23:00, Th 12:00-24:00" is common; treat a comma between a time and a day as a new rule
    for (const raw of text.replace(/(\d|off)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/g, '$1;').split(';')) {
      const rule = raw.trim();
      if (!rule || /^(PH|SH)\s+\S+$/.test(rule)) continue; // public and school holidays are not checked
      const m = rule.match(/^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)?\s*(.+)$/);
      const days = new Set();
      if (!m[1]) DAYS.forEach((_, i) => days.add(i));
      else for (const part of m[1].replace(/\s/g, '').split(',')) {
        const ends = part.split('-').map(d => DAYS.indexOf(d));
        if (ends.length > 2) return null;
        for (let d = ends[0]; ; d = (d + 1) % 7) { days.add(d); if (d === ends[ends.length - 1]) break; }
      }
      let spans = [];
      if (!/^(off|closed)$/.test(m[2])) {
        for (const s of m[2].split(',')) {
          const t = s.trim().match(/^(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)$/);
          if (!t) return null;
          const from = t[1] * 60 + +t[2]; let to = t[3] * 60 + +t[4];
          if (to <= from) to += 1440;
          spans.push([from, to]);
        }
      }
      days.forEach(d => { week[d] = spans; });
    }
    if (!week.some(d => d.length)) return null;
    const day = now.getDay(), min = now.getHours() * 60 + now.getMinutes();
    return week[day].some(([a, b]) => min >= a && min < b) || week[(day + 6) % 7].some(([a, b]) => min + 1440 >= a && min + 1440 < b);
  }

  // When an open place closes, to the nearest 5 minutes: a Date, Infinity if not within a day, null if unknown.
  function openUntil(text, now) {
    if (!isOpen(text, now)) return null;
    const t = new Date(now); t.setMinutes(Math.floor(t.getMinutes() / 5) * 5, 0, 0);
    for (let i = 0; i < 288; i++) { t.setMinutes(t.getMinutes() + 5); if (!isOpen(text, t)) return t; }
    return Infinity;
  }

  // Compass bearing from a to b, in degrees clockwise from north.
  function bearing(a, b) {
    const r = Math.PI / 180, dy = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
    const dx = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
    return (Math.atan2(dy, dx) / r + 360) % 360;
  }

  // Turns one OpenStreetMap element into a place, or null if its restroom is known to be off limits.
  // kind 'free' needs no purchase, 'buy' expects one. sure means the map says who may use the restroom.
  function toPlace(e, here, now) {
    const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (lat == null || lon == null) return null;
    const toilet = t.amenity === 'toilets', access = toilet ? t.access : t['toilets:access'];
    if (/^(private|no|employees|residents|permit)$/.test(access || '')) return null;
    if (!toilet && (t.toilets === 'no' || t.takeaway === 'only' || /^(private|no|permit)$/.test(t.access || ''))) return null;
    const library = t.amenity === 'library', open2all = /^(yes|public|permissive)$/.test(access || '');
    let kind = 'free', sure = true, note;
    if (toilet) {
      if (access === 'customers') { kind = 'buy'; note = 'Restroom here is for customers. Expect to buy something.'; }
      else if (open2all) note = 'Open to the public.';
      else { sure = false; note = 'A restroom is mapped here, but not who may use it.'; }
    } else if (open2all) note = 'Restroom open to anyone, no purchase needed.';
    else {
      if (!library) kind = 'buy';
      sure = access === 'customers';
      note = library ? 'Libraries usually have a restroom. Ask at the desk.' : sure ? 'Restroom is for customers.' : t.toilets === 'yes' ? 'Has a restroom.' : '';
    }
    const fee = toilet ? t.fee : t['toilets:fee'], charge = toilet ? t.charge : t['toilets:charge'];
    const type = toilet ? (kind === 'buy' ? 'Customer restroom' : 'Public restroom') : TYPES[t.amenity] || 'Bar';
    const icon = toilet ? 'toilet' : library ? 'library' : /^(cafe|fast_food)$/.test(t.amenity) ? t.amenity : 'bar';
    return {
      id: e.type + '/' + e.id, lat, lon, kind, icon, sure, note, type, name: t.name || type,
      address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
      hours: t.opening_hours || '', open: isOpen(t.opening_hours, now),
      fee: fee === 'no' ? 'Free' : charge ? 'Costs ' + charge : fee && fee !== 'no' ? 'There is a fee' : '',
      wheelchair: (toilet ? t.wheelchair : t['toilets:wheelchair']) || '',
      baby: t.changing_table === 'yes', metres: distance(here, { lat, lon })
    };
  }

  function buildQuery(here, step, kinds) {
    const part = (kind, tags) => kinds.includes(kind) ? `nwr(around:${step[kind]},${here.lat.toFixed(5)},${here.lon.toFixed(5)})[amenity~"${tags}"];` : '';
    return '[out:json][timeout:20];(' + part('free', FREE) + part('buy', BUY) + ');out center tags;';
  }

  // An empty answer may only mean this server doesn't cover the area, so the next one is asked too.
  async function ask(query, here) {
    let last, answered = false;
    for (const url of servers(here)) {
      if (answered && url.includes('private.coffee')) break; // only a backup for when the first one fails
      try {
        const send = () => fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(20000) });
        let r = await send();
        for (let i = 0; r.status === 429 && i < 3; i++) { await new Promise(ok => setTimeout(ok, 2500)); r = await send(); } // busy: it asks callers to slow down
        if (!r.ok) throw new Error('Map service answered ' + r.status);
        const j = await r.json(); // a broken server sends an HTML error page with status 200, which fails here
        if (/error|timed out/i.test(j.remark || '')) throw new Error(j.remark);
        if (j.elements.length) return j.elements;
        answered = true;
      } catch (e) { last = e; }
    }
    if (answered) return [];
    throw last;
  }

  async function findPlaces(here, askFn = ask, now = new Date()) {
    const found = new Map();
    let kinds = ['free', 'buy'];
    for (const step of STEPS) {
      let elements;
      try { elements = await askFn(buildQuery(here, step, kinds), here); }
      catch (e) { if (found.size) break; throw e; }
      for (const e of elements) { const p = toPlace(e, here, now); if (p) found.set(p.id, p); }
      kinds = kinds.filter(k => ![...found.values()].some(p => p.kind === k && p.open !== false));
      if (!kinds.length) break;
    }
    return [...found.values()];
  }

  // Nearest first; places known to be closed, or that turned this person away, go last.
  function rank(places, notes = {}) {
    const back = p => (notes[p.id] === 'no' ? 2 : 0) + (p.open === false ? 1 : 0);
    return [...places].sort((a, b) => back(a) - back(b) || a.metres - b.metres);
  }

  // Extra metres a place is "worth" for each thing the map doesn't confirm, so that a sure thing a little
  // farther on beats a gamble next door.
  const cost = (p, notes = {}) => p.metres + (p.open === true ? 0 : p.open === false ? 1e6 : p.icon === 'toilet' ? 100 : 300) +
    (p.sure || notes[p.id] === 'yes' ? 0 : p.icon === 'library' ? 300 : 150) + (notes[p.id] === 'no' ? 2e6 : 0);

  // The one place to send someone, and one backup of the other kind. No purchase wins unless it is over about
  // 15 minutes on foot and buying something is less than half as far.
  function pick(places, notes = {}) {
    const best = kind => places.filter(p => p.kind === kind).sort((a, b) => cost(a, notes) - cost(b, notes))[0];
    const free = best('free'), buy = best('buy');
    if (!free || !buy) return [free || buy].filter(Boolean);
    const bad = p => p.open === false || notes[p.id] === 'no';
    return bad(free) && !bad(buy) || (!bad(buy) && free.metres > 900 && buy.metres < free.metres / 2) ? [buy, free] : [free, buy];
  }

  root.Places = { distance, bearing, isOpen, openUntil, toPlace, buildQuery, findPlaces, rank, pick, servers };
  if (typeof module !== 'undefined') module.exports = root.Places;
})(globalThis);
