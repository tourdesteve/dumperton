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
  const RADII = [1500, 7000, 30000]; // metres; widened only for a kind that has no result yet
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

  // Turns one OpenStreetMap element into a place, or null if its restroom is known to be off limits.
  function toPlace(e, here, now) {
    const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (lat == null || lon == null) return null;
    const toilet = t.amenity === 'toilets', access = toilet ? t.access : t['toilets:access'];
    if (/^(private|no|employees|residents|permit)$/.test(access || '')) return null;
    if (!toilet && t.toilets === 'no') return null;
    let kind = 'public', sure = true, note;
    if (toilet) {
      if (access === 'customers') { kind = 'bar'; note = 'Restroom here is for customers. Expect to buy something.'; }
      else if (/^(yes|public|permissive)$/.test(access || '')) note = 'Open to the public.';
      else { sure = false; note = 'A restroom is mapped here, but not who may use it.'; }
    } else {
      kind = 'bar';
      if (/^(yes|public|permissive)$/.test(access || '')) note = 'Restroom open to anyone, no purchase needed.';
      else if (access === 'customers') note = 'Restroom is for customers. Buy a drink.';
      else if (t.toilets === 'yes') { sure = false; note = 'Has a restroom.'; }
      else { sure = false; note = ''; }
    }
    const fee = toilet ? t.fee : t['toilets:fee'], charge = toilet ? t.charge : t['toilets:charge'];
    const type = toilet ? (kind === 'bar' ? 'Customer restroom' : 'Public restroom') : { bar: 'Bar', pub: 'Pub', biergarten: 'Beer garden' }[t.amenity] || 'Bar';
    return {
      id: e.type + '/' + e.id, lat, lon, kind, sure, note, type, name: t.name || type,
      address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
      hours: t.opening_hours || '', open: isOpen(t.opening_hours, now),
      fee: fee === 'no' ? 'Free' : charge ? 'Costs ' + charge : fee && fee !== 'no' ? 'There is a fee' : '',
      wheelchair: (toilet ? t.wheelchair : t['toilets:wheelchair']) || '',
      baby: t.changing_table === 'yes', metres: distance(here, { lat, lon })
    };
  }

  function buildQuery(here, radius, kinds) {
    const at = `(around:${radius},${here.lat.toFixed(5)},${here.lon.toFixed(5)})`;
    return '[out:json][timeout:20];(' +
      (kinds.includes('public') ? `nwr${at}[amenity=toilets];` : '') +
      (kinds.includes('bar') ? `nwr${at}[amenity~"^(bar|pub|biergarten)$"];` : '') + ');out center tags;';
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
    let kinds = ['public', 'bar'];
    for (const radius of RADII) {
      let elements;
      try { elements = await askFn(buildQuery(here, radius, kinds), here); }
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

  root.Places = { distance, isOpen, toPlace, buildQuery, findPlaces, rank, servers };
  if (typeof module !== 'undefined') module.exports = root.Places;
})(globalThis);
