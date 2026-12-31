// What visitors share: code reports and ratings. Runs on Cloudflare Pages, at /api/... .
// Needs a D1 database bound as DB. The README has the setup steps.
export const RATINGS = ['throne', 'solid', 'job', 'hover', 'held'];
const PLACE = /^(node|way|relation)\/\d{1,15}$/, DEVICE = /^[\w-]{16,64}$/;
const DAY = 864e5, MAX_IDS = 5000;

// Test versions (*.pages.dev) share the database but keep to rows of their own.
const areaOf = url => url.hostname === 'dumperton.com' || url.hostname === 'www.dumperton.com' ? 'live' : 'test';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const stop = (status, error) => { throw Object.assign(new Error(error), { status }); };
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

let ready;
const prepare = db => ready ??= db.batch([
  `CREATE TABLE IF NOT EXISTS reports (area TEXT, place TEXT, kind TEXT, device TEXT, value TEXT, at INTEGER, PRIMARY KEY (area, place, kind, device)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS salts (day INTEGER PRIMARY KEY, salt TEXT)`,
  `CREATE TABLE IF NOT EXISTS limits (day INTEGER, who TEXT, n INTEGER, PRIMARY KEY (day, who)) WITHOUT ROWID`
].map(sql => db.prepare(sql))).catch(e => { ready = null; throw e; });

// Counts what one connection sends in a day. The address itself is never stored, only a code mixed with a random
// salt that is thrown away with the count once the day is over.
async function limit({ env, request }, most) {
  const day = Math.floor(Date.now() / DAY), ip = request.headers.get('CF-Connecting-IP') || '';
  const { salt } = await env.DB.prepare('INSERT INTO salts VALUES (?, ?) ON CONFLICT DO UPDATE SET day = day RETURNING salt').bind(day, crypto.randomUUID()).first();
  const { n } = await env.DB.prepare('INSERT INTO limits VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1 RETURNING n').bind(day, await hash(salt + ip)).first();
  if (n === 1) await env.DB.batch(['limits', 'salts'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE day < ?`).bind(day)));
  if (n > most) stop(429, 'That’s enough for today. Try again tomorrow.');
}

// { place: { code: { yes, no, last }, ratings: { throne: 2 } } }, only for places with something to say.
async function summary({ env, area }, ids) {
  const list = JSON.stringify(ids), out = {}, of = place => out[place] ??= { ratings: {} };
  // Locks change, so code reports count for a year
  const said = await env.DB.prepare(`SELECT place, kind, value, COUNT(*) AS n, MAX(at) AS last FROM reports WHERE area = ? AND place IN (SELECT value FROM json_each(?)) AND (kind = 'rating' OR at > ?) GROUP BY place, kind, value`).bind(area, list, Date.now() - 365 * DAY).all();
  for (const r of said.results) {
    if (r.kind === 'rating') of(r.place).ratings[r.value] = r.n;
    else { const c = of(r.place).code ??= { yes: 0, no: 0, last: '', at: 0 }; c[r.value] = r.n; if (r.last > c.at) { c.at = r.last; c.last = r.value; } }
  }
  return out;
}

const body = async request => { try { return await request.json() || {}; } catch { stop(400, 'Bad request.'); } };

const routes = {
  async 'POST notes'(c) {
    const { ids } = await body(c.request);
    if (!Array.isArray(ids) || ids.length > MAX_IDS || !ids.every(id => PLACE.test(id))) stop(400, 'Bad request.');
    return json({ places: await summary(c, ids) });
  },

  // One rating and one code report per device for each place; sending again changes it.
  async 'POST report'(c) {
    const { place, device, kind, value } = await body(c.request);
    if (!PLACE.test(place) || !DEVICE.test(device) || !(kind === 'rating' ? RATINGS : kind === 'code' ? ['yes', 'no'] : []).includes(value)) stop(400, 'Bad request.');
    await limit(c, 100);
    await c.env.DB.prepare('INSERT INTO reports VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value, at = excluded.at').bind(c.area, place, kind, device, value, Date.now()).run();
    return json({ places: await summary(c, [place]) });
  }
};

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url), name = (params.path || []).join('/');
  try {
    const route = Object.hasOwn(routes, `${request.method} ${name}`) && routes[`${request.method} ${name}`];
    if (!route) stop(404, 'Not found.');
    const origin = request.headers.get('Origin');
    if (request.method === 'POST' && origin && origin !== url.origin) stop(403, 'Not allowed from another site.');
    if (!env.DB) { // on a test version, name any database that was connected under another name
      const others = areaOf(url) === 'test' ? Object.keys(env).filter(k => k !== 'ASSETS' && typeof env[k]?.prepare === 'function') : [];
      stop(503, 'Sharing isn’t set up yet.' + (others.length ? ` Expected DB, found ${others.join(', ')}.` : ''));
    }
    await prepare(env.DB);
    return await route({ request, env, area: areaOf(url) });
  } catch (e) {
    if (!e.status) console.error(e);
    return json({ error: e.status ? e.message : 'Something went wrong. Try again in a minute.' }, e.status || 500);
  }
}
