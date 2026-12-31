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
  // After the first answer is on screen, the app looks this far for the rest; further still where little was found.
  const WIDE = { free: 3000, buy: 1500 }, SPARSE = { free: 7000, buy: 5000 };
  const QUERY = {
    free: ['[amenity~"^(toilets|library)$"]'],
    buy: ['[amenity~"^(bar|pub|biergarten|cafe|fast_food|restaurant|food_court|fuel)$"]', '[shop~"^(supermarket|department_store|mall)$"]']
  };
  // Parks, stations, hotels and the like that the map says have a restroom. Slow to look up, so left for the second look.
  const TAGGED = { free: ['["toilets:access"~"^(yes|public|permissive)$"]'], buy: ['[toilets=yes]'] };
  const TYPES = { library: 'Library', bar: 'Bar', pub: 'Pub', biergarten: 'Beer garden', cafe: 'Café', fast_food: 'Fast food', restaurant: 'Restaurant', food_court: 'Food court', fuel: 'Gas station', supermarket: 'Supermarket', department_store: 'Department store', mall: 'Mall' };
  const ICONS = { library: 'library', bar: 'bar', pub: 'bar', biergarten: 'bar', cafe: 'cafe', fast_food: 'fast_food', restaurant: 'restaurant', food_court: 'restaurant', fuel: 'fuel' };
  const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  function distance(a, b) {
    const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lon - a.lon) * r / 2);
    return 12742000 * Math.asin(Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y));
  }

  // Reads opening hours into the open spans of each weekday, in minutes, Sunday first. 'always', 'never', or null
  // for anything outside the common formats, which is never guessed at.
  function read(text) {
    if (!text) return null;
    if (text.trim() === '24/7') return 'always';
    if (/^"?(temporarily |permanently )?(closed|off)"?$/i.test(text.trim())) return 'never';
    const week = Array.from({ length: 7 }, () => []);
    // "Mo-We 12:00-23:00, Th 12:00-24:00" is common; treat a comma between a time and a day as a new rule
    for (const raw of text.replace(/(\d|off)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/g, '$1;').split(';')) {
      const rule = raw.trim();
      if (!rule || /^(PH|SH)\s+\S+$/.test(rule)) continue; // public and school holidays are not checked
      const m = rule.match(/^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)?\s*(.+)$/);
      if (!m) return null;
      const days = new Set();
      if (!m[1]) DAYS.forEach((_, i) => days.add(i));
      else for (const part of m[1].replace(/\s/g, '').split(',')) {
        const ends = part.split('-').map(d => DAYS.indexOf(d));
        if (ends.length > 2) return null;
        for (let d = ends[0]; ; d = (d + 1) % 7) { days.add(d); if (d === ends[ends.length - 1]) break; }
      }
      const spans = [];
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
    return week.some(d => d.length) ? week : null;
  }
  const known = new Map();
  const week = text => { if (!known.has(text)) known.set(text, read(text)); return known.get(text); };

  // true = open, false = closed, null = can't tell. now is the time on the wall at the place.
  function isOpen(text, now) {
    const w = week(text);
    if (typeof w === 'string') return w === 'always';
    if (!w) return null;
    const day = now.getDay(), min = now.getHours() * 60 + now.getMinutes();
    return w[day].some(([a, b]) => min >= a && min < b) || w[(day + 6) % 7].some(([a, b]) => min + 1440 >= a && min + 1440 < b);
  }

  // The next time isOpen changes to `to`, checked every 5 minutes; undefined if not within so many days.
  function turns(text, now, to, days) {
    const t = new Date(now); t.setMinutes(Math.floor(t.getMinutes() / 5) * 5, 0, 0);
    for (let i = 0; i < 288 * days; i++) { t.setMinutes(t.getMinutes() + 5); if (isOpen(text, t) === to) return t; }
  }
  // When an open place closes: a Date, Infinity if not within a day, null if it isn't open or that's unknown.
  const openUntil = (text, now) => isOpen(text, now) ? turns(text, now, false, 1) ?? Infinity : null;
  // When a closed place opens: a Date, or null if it isn't closed or that's unknown.
  const opensAt = (text, now) => isOpen(text, now) === false && week(text) !== 'never' ? turns(text, now, true, 7) ?? null : null;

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
    const library = t.amenity === 'library', what = TYPES[t.amenity] ? t.amenity : t.shop, open2all = /^(yes|public|permissive)$/.test(access || '');
    let kind = 'free', sure = true, note;
    if (toilet) {
      if (access === 'customers') { kind = 'buy'; note = 'Restroom here is for customers. Expect to buy something.'; }
      else if (open2all) note = 'Open to the public.';
      else { sure = false; note = 'A restroom is mapped here, but not who may use it.'; }
    } else if (open2all) note = 'Restroom open to anyone, no purchase needed.';
    else {
      const civic = /^(community_centre|townhall|place_of_worship)$/.test(t.amenity || '') || t.leisure || t.railway || t.public_transport || t.tourism === 'information';
      if (!library && !civic) kind = 'buy';
      sure = access === 'customers';
      note = library ? 'Libraries usually have a restroom. Ask at the desk.' : sure ? 'Restroom is for customers.' : t.toilets === 'yes' ? 'Has a restroom.' : '';
    }
    const fee = toilet ? t.fee : t['toilets:fee'], charge = toilet ? t.charge : t['toilets:charge'];
    const type = toilet ? (kind === 'buy' ? 'Customer restroom' : 'Public restroom') : TYPES[what] || 'Place with a restroom';
    const icon = toilet ? 'toilet' : ICONS[what] || (t.shop ? 'shop' : 'spot');
    return {
      id: e.type + '/' + e.id, lat, lon, kind, icon, sure, note, type, name: t.name || type,
      address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
      town: [t['addr:city'], t['addr:state'], t['addr:postcode']].filter(Boolean).join(' '),
      hours: t.opening_hours || '', open: isOpen(t.opening_hours, now),
      fee: fee === 'no' ? 'Free' : charge ? 'Costs ' + charge : fee && fee !== 'no' ? 'There is a fee' : '',
      wheelchair: (toilet ? t.wheelchair : t['toilets:wheelchair']) || '',
      baby: t.changing_table === 'yes', metres: distance(here, { lat, lon })
    };
  }

  function buildQuery(at, step, kinds, tagged) {
    const near = kind => `(around:${step[kind]},${at.lat.toFixed(5)},${at.lon.toFixed(5)})`;
    return '[out:json][timeout:20];(' + kinds.flatMap(k => [...QUERY[k], ...tagged ? TAGGED[k] : []].map(tags => `nwr${near(k)}${tags};`)).join('') + ');out center tags;';
  }

  // An empty answer may only mean this server doesn't cover the area, so the next one is asked too.
  async function ask(query, here, { wait = 20000, attempts = 4, backup = true } = {}) {
    let last, answered = false;
    for (const url of servers(here)) {
      if ((answered || !backup) && url.includes('private.coffee')) break; // only a backup for when the first one fails
      try {
        for (let tries = 1; ; tries++) {
          try {
            const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(wait) });
            if (!r.ok) throw Object.assign(new Error('Map service answered ' + r.status), { busy: r.status === 429 || r.status === 504 });
            const j = await r.json(); // a broken server sends an HTML error page with status 200, which fails here
            if (/error|timed out/i.test(j.remark || '')) throw Object.assign(new Error(j.remark), { busy: true });
            if (j.elements.length) return j.elements;
            answered = true; break;
          } catch (e) {
            if (!e.busy || tries >= attempts) throw e;
            await new Promise(ok => setTimeout(ok, 2500)); // busy: it asks callers to slow down
          }
        }
      } catch (e) { last = e; }
    }
    if (answered) return [];
    throw last;
  }

  // Everything within step of `at`, with distances measured from `here`.
  async function findAround(at, here, step, now, askFn = ask, kinds = ['free', 'buy'], tagged = true) {
    return (await askFn(buildQuery(at, step, kinds, tagged), at)).map(e => toPlace(e, here, now)).filter(Boolean);
  }

  // Matches a name however its punctuation and accents are typed, so "luckys" finds "Lucky's".
  const LOOSE = { a: '[aàáâäãå]', c: '[cç]', e: '[eèéêë]', i: '[iìíîï]', n: '[nñ]', o: '[oòóôöõ]', u: '[uùúûü]' };
  function namePattern(text) {
    const words = text.normalize('NFD').replace(/[\u0300-\u036f.'’]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    return words.length ? '(^|[ (-])' + words.map(w => [...w].map(c => LOOSE[c] || c).join("['’.]?")).join("['’.]?.{1,3}") : '';
  }

  // Places with that name within about half an hour's drive, nearest first.
  async function findNamed(text, here, now, askFn = ask) {
    const name = namePattern(text);
    if (name.length < 12) return [];
    // A box, because this server takes far longer over a circle of this size
    const h = 0.225, w = h / Math.max(0.2, Math.cos(here.lat * Math.PI / 180));
    const near = `(${[here.lat - h, here.lon - w, here.lat + h, here.lon + w].map(n => n.toFixed(4))})`;
    const query = '[out:json][timeout:15];(' + [...QUERY.free, ...QUERY.buy].map(tags => `nwr${near}${tags}[name~"${name}",i];`).join('') + ');out center tags;';
    return rank((await askFn(query, here, { wait: 12000, attempts: 1, backup: false })).map(e => toPlace(e, here, now)).filter(Boolean));
  }

  // The quick first look: stops as soon as there is somewhere of each kind to go.
  async function findPlaces(here, now = new Date(), askFn = ask) {
    const found = new Map();
    let kinds = ['free', 'buy'];
    for (const step of STEPS) {
      try { for (const p of await findAround(here, here, step, now, askFn, kinds, false)) found.set(p.id, p); }
      catch (e) { if (found.size) break; throw e; }
      kinds = kinds.filter(k => ![...found.values()].some(p => p.kind === k && p.open !== false));
      if (!kinds.length) break;
    }
    return [...found.values()];
  }

  // Best to worst. The keys are stored, so change the words freely but not the keys.
  const RATINGS = {
    throne: ['👑', 'The throne room', 'The council is drafting a plaque.'],
    solid: ['🧻', 'A solid number two', 'High praise around here.'],
    job: ['🚽', 'Gets the job done', 'No notes. No lingering.'],
    hover: ['🦵', 'Hover only', 'Your thighs have served the town.'],
    held: ['🙈', 'Should have held it', 'The council sends its condolences.']
  };

  // Adds what visitors shared about a place: code, whether you must buy something to get in; rating, the most
  // common one and how many people rated it; photos. Somewhere that needs a purchase stops counting as free.
  function hear(p, said = {}) {
    const c = said.code, votes = Object.keys(RATINGS).map(k => [k, said.ratings?.[k] || 0]), all = votes.reduce((n, v) => n + v[1], 0);
    p.code = !c ? null : c.yes === c.no ? c.last === 'yes' : c.yes > c.no;
    p.rating = all ? { key: votes.reduce((a, b) => b[1] > a[1] ? b : a)[0], count: all } : null;
    p.photos = said.photos || [];
    p.mapKind ??= p.kind; p.kind = p.code ? 'buy' : p.mapKind;
    return p;
  }

  // Nearest first; places known to be closed, or that turned this person away, go last.
  function rank(places, notes = {}) {
    const back = p => (notes[p.id] === 'no' ? 2 : 0) + (p.open === false ? 1 : 0);
    return [...places].sort((a, b) => back(a) - back(b) || a.metres - b.metres);
  }

  // Extra metres a place is "worth" for each thing the map doesn't confirm, so that a sure thing a little
  // farther on beats a gamble next door.
  const cost = (p, notes = {}) => p.metres + (p.open === true ? 0 : p.open === false ? 1e6 : p.icon === 'toilet' ? 100 : 300) +
    (p.sure || notes[p.id] === 'yes' ? 0 : p.icon === 'library' ? 300 : 150) + (p.icon === 'restaurant' ? 100 : 0) + // a table is more to ask than a counter
    (notes[p.id] === 'no' ? 2e6 : 0);

  // The one place to send someone, and one backup of the other kind. No purchase wins unless it is over about
  // 15 minutes on foot and buying something is less than half as far.
  function pick(places, notes = {}) {
    const best = kind => places.filter(p => p.kind === kind).sort((a, b) => cost(a, notes) - cost(b, notes))[0];
    const free = best('free'), buy = best('buy');
    if (!free || !buy) return [free || buy].filter(Boolean);
    const bad = p => p.open === false || notes[p.id] === 'no';
    return bad(free) && !bad(buy) || (!bad(buy) && free.metres > 900 && buy.metres < free.metres / 2) ? [buy, free] : [free, buy];
  }

  root.Places = { distance, bearing, WIDE, SPARSE, isOpen, openUntil, opensAt, toPlace, buildQuery, findPlaces, findAround, namePattern, findNamed, RATINGS, hear, rank, pick, servers };
  if (typeof module !== 'undefined') module.exports = root.Places;
})(globalThis);
