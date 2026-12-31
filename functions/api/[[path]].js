// What visitors share: code reports, ratings and photos. Runs on Cloudflare Pages, at /api/... .
// Needs a D1 database bound as DB. Photos also need a secret named ADMIN_KEY, the password for /review;
// without it nobody could check them, so none are accepted. The README has the setup steps.
export const RATINGS = ['throne', 'solid', 'job', 'hover', 'held'];
const PLACE = /^(node|way|relation)\/\d{1,15}$/, DEVICE = /^[\w-]{16,64}$/, PHOTO = /^[0-9a-f-]{36}$/;
const DAY = 864e5, MAX_PHOTO = 600_000, MAX_WAITING = 300, MAX_IDS = 5000;

// Test versions (*.pages.dev) share the database but keep to rows of their own.
const areaOf = url => url.hostname === 'dumperton.com' || url.hostname === 'www.dumperton.com' ? 'live' : 'test';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const stop = (status, error) => { throw Object.assign(new Error(error), { status }); };
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

let ready;
const prepare = db => ready ??= db.batch([
  `CREATE TABLE IF NOT EXISTS reports (area TEXT, place TEXT, kind TEXT, device TEXT, value TEXT, at INTEGER, PRIMARY KEY (area, place, kind, device)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, area TEXT, place TEXT, name TEXT, status TEXT, kept INTEGER DEFAULT 0, at INTEGER, data BLOB)`,
  `CREATE INDEX IF NOT EXISTS photos_place ON photos (area, place, status)`,
  `CREATE INDEX IF NOT EXISTS photos_status ON photos (area, status, at)`,
  `CREATE TABLE IF NOT EXISTS limits (day INTEGER, who TEXT, n INTEGER, PRIMARY KEY (day, who)) WITHOUT ROWID`
].map(sql => db.prepare(sql))).catch(e => { ready = null; throw e; });

// Counts what one connection sends in a day. The address itself is never stored, only a code that changes daily.
async function limit({ env, request }, what, most, add = 1) {
  const day = Math.floor(Date.now() / DAY), ip = request.headers.get('CF-Connecting-IP') || '';
  const who = what + ':' + (await hash([env.ADMIN_KEY, day, ip].join('|'))).slice(0, 32);
  const row = add
    ? await env.DB.prepare('INSERT INTO limits VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1 RETURNING n').bind(day, who).first()
    : await env.DB.prepare('SELECT n FROM limits WHERE day = ? AND who = ?').bind(day, who).first();
  if (row?.n === 1 && add) await env.DB.prepare('DELETE FROM limits WHERE day < ?').bind(day).run();
  if (row?.n > most || (!add && row?.n >= most)) stop(429, 'That’s enough for today. Try again tomorrow.');
}

async function admin(c) {
  if (!c.env.ADMIN_KEY) stop(503, 'No password is set up yet.');
  await limit(c, 'login', 20, 0);
  const given = (c.request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (await hash(given) === await hash(encodeURIComponent(c.env.ADMIN_KEY))) return; // encoded, as headers can't carry every letter
  await limit(c, 'login', 20);
  stop(401, 'Wrong password.');
}

// { place: { code: { yes, no, last }, ratings: { throne: 2 }, photos: [id] } }, only for places with something to say.
async function summary({ env, area }, ids) {
  const list = JSON.stringify(ids), out = {}, of = place => out[place] ??= { ratings: {}, photos: [] };
  const [said, pics] = await env.DB.batch([
    // Locks change, so code reports count for a year
    env.DB.prepare(`SELECT place, kind, value, COUNT(*) AS n, MAX(at) AS last FROM reports WHERE area = ? AND place IN (SELECT value FROM json_each(?)) AND (kind = 'rating' OR at > ?) GROUP BY place, kind, value`).bind(area, list, Date.now() - 365 * DAY),
    env.DB.prepare(`SELECT place, id FROM photos WHERE area = ? AND place IN (SELECT value FROM json_each(?)) AND status = 'shown' ORDER BY at DESC`).bind(area, list)
  ]);
  for (const r of said.results) {
    if (r.kind === 'rating') of(r.place).ratings[r.value] = r.n;
    else { const c = of(r.place).code ??= { yes: 0, no: 0, last: '', at: 0 }; c[r.value] = r.n; if (r.last > c.at) { c.at = r.last; c.last = r.value; } }
  }
  for (const r of pics.results) if (of(r.place).photos.length < 6) of(r.place).photos.push(r.id);
  return out;
}

const body = async request => { try { return await request.json() || {}; } catch { stop(400, 'Bad request.'); } };

const routes = {
  async 'POST notes'(c) {
    const { ids } = await body(c.request);
    if (!Array.isArray(ids) || ids.length > MAX_IDS || !ids.every(id => PLACE.test(id))) stop(400, 'Bad request.');
    return json({ places: await summary(c, ids), photos: !!c.env.ADMIN_KEY });
  },

  // One rating and one code report per device for each place; sending again changes it.
  async 'POST report'(c) {
    const { place, device, kind, value } = await body(c.request);
    if (!PLACE.test(place) || !DEVICE.test(device) || !(kind === 'rating' ? RATINGS : kind === 'code' ? ['yes', 'no'] : []).includes(value)) stop(400, 'Bad request.');
    await limit(c, 'report', 100);
    await c.env.DB.prepare('INSERT INTO reports VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value, at = excluded.at').bind(c.area, place, kind, device, value, Date.now()).run();
    return json({ places: await summary(c, [place]) });
  },

  async 'POST photo'(c) {
    if (!c.env.ADMIN_KEY) stop(503, 'Photos aren’t open yet.');
    const place = c.url.searchParams.get('place') || '', name = (c.url.searchParams.get('name') || '').slice(0, 100);
    if (!PLACE.test(place)) stop(400, 'Bad request.');
    if (+c.request.headers.get('Content-Length') > MAX_PHOTO) stop(413, 'That photo is too big.');
    await limit(c, 'photo', 10);
    const data = new Uint8Array(await c.request.arrayBuffer());
    if (data.length > MAX_PHOTO) stop(413, 'That photo is too big.');
    if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) stop(415, 'That isn’t a photo we can read.');
    const waiting = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM photos WHERE area = ? AND status = 'waiting'`).bind(c.area).first();
    if (waiting.n >= MAX_WAITING) stop(503, 'Too many photos are waiting to be checked. Try again later.');
    await c.env.DB.prepare(`INSERT INTO photos (id, area, place, name, status, at, data) VALUES (?, ?, ?, ?, 'waiting', ?, ?)`).bind(crypto.randomUUID(), c.area, place, name, Date.now(), data.buffer).run();
    return json({ ok: true });
  },

  async 'GET photo'(c) {
    const row = PHOTO.test(c.id) && await c.env.DB.prepare('SELECT status, data FROM photos WHERE id = ? AND area = ?').bind(c.id, c.area).first();
    if (!row) stop(404, 'No such photo.');
    if (row.status !== 'shown') await admin(c);
    return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': row.status === 'shown' ? 'public, max-age=3600' : 'no-store' } });
  },

  // A reported photo is hidden until it is checked again. One that was checked and kept stays up, but is listed for another look.
  async 'POST flag'(c) {
    const { id } = await body(c.request);
    if (!PHOTO.test(id)) stop(400, 'Bad request.');
    await limit(c, 'flag', 20);
    await c.env.DB.prepare(`UPDATE photos SET status = CASE kept WHEN 0 THEN 'waiting' ELSE status END, kept = CASE kept WHEN 0 THEN -1 ELSE 2 END WHERE id = ? AND area = ? AND status = 'shown' AND kept IN (0, 1)`).bind(id, c.area).run();
    return json({ ok: true });
  },

  // kept: 0 new, -1 reported and hidden, 1 kept after a report, 2 kept and reported again
  async 'GET review'(c) {
    await admin(c);
    const { results } = await c.env.DB.prepare(`SELECT id, place, name, at, kept FROM photos WHERE area = ? AND (status = 'waiting' OR kept = 2) ORDER BY at LIMIT 50`).bind(c.area).all();
    return json({ photos: results.map(({ kept, ...p }) => ({ ...p, reported: kept !== 0 })), test: c.area === 'test' });
  },

  async 'POST review'(c) {
    await admin(c);
    const { id, keep } = await body(c.request);
    if (!PHOTO.test(id) || typeof keep !== 'boolean') stop(400, 'Bad request.');
    await (keep
      ? c.env.DB.prepare(`UPDATE photos SET status = 'shown', kept = CASE kept WHEN 0 THEN 0 ELSE 1 END WHERE id = ? AND area = ?`)
      : c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND area = ?')).bind(id, c.area).run();
    return json({ ok: true });
  }
};

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url), [name, id = ''] = params.path || [];
  try {
    const route = Object.hasOwn(routes, `${request.method} ${name}`) && routes[`${request.method} ${name}`];
    if (!route) stop(404, 'Not found.');
    const origin = request.headers.get('Origin');
    if (request.method === 'POST' && origin && origin !== url.origin) stop(403, 'Not allowed from another site.');
    if (!env.DB) stop(503, 'Sharing isn’t set up yet.');
    await prepare(env.DB);
    return await route({ request, env, url, id, area: areaOf(url) });
  } catch (e) {
    if (!e.status) console.error(e);
    return json({ error: e.status ? e.message : 'Something went wrong. Try again in a minute.' }, e.status || 500);
  }
}
