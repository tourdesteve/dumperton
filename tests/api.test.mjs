// Runs the shared-notes server against an in-memory database. Needs Node 22.13 or later.
import a from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const code = readFileSync(new URL('../functions/api/[[path]].js', import.meta.url), 'utf8');
const { onRequest, RATINGS } = await import('data:text/javascript,' + encodeURIComponent(code));
a.deepEqual(RATINGS, Object.keys(createRequire(import.meta.url)('../places.js').RATINGS), 'the app and the server must know the same ratings');

const db = new DatabaseSync(':memory:');
const DB = { // the parts of Cloudflare's D1 the server uses
  prepare(sql, args = []) {
    const st = () => db.prepare(sql);
    return { bind: (...v) => DB.prepare(sql, v.map(x => x instanceof ArrayBuffer ? new Uint8Array(x) : x)), first: async () => st().get(...args) ?? null, all: async () => ({ results: st().all(...args) }), run: async () => st().run(...args) };
  },
  batch: async list => Promise.all(list.map(s => s.all()))
};
const env = { DB, ADMIN_KEY: 'pässword' };
async function call(method, path, body, { host = 'dumperton.com', key, ip = '1.1.1.1', headers = {}, on = env } = {}) {
  const raw = body instanceof Uint8Array, url = `https://${host}/api/${path}`;
  const request = new Request(url, { method, body: raw ? body : body && JSON.stringify(body), headers: { 'CF-Connecting-IP': ip, ...key && { Authorization: 'Bearer ' + encodeURIComponent(key) }, ...headers } });
  const r = await onRequest({ request, env: on, params: { path: new URL(url).pathname.split('/').slice(2) } });
  return { status: r.status, data: r.headers.get('Content-Type').includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
}
const P = 'node/1', dev = n => `device-number-${n}-xxxx`, report = (n, kind, value, more) => call('POST', 'report', { place: P, device: dev(n), kind, value }, more);
const notes = async more => (await call('POST', 'notes', { ids: [P, 'way/2'] }, more)).data;

// reports: one per device, changeable, counted per place
a.deepEqual((await notes()).places, {});
await report(1, 'rating', 'hover'); await report(2, 'rating', 'throne'); await report(1, 'rating', 'throne'); await report(1, 'code', 'yes');
let said = (await notes()).places[P];
a.deepEqual(said.ratings, { throne: 2 }); a.equal(said.code.yes, 1); a.equal(said.code.last, 'yes');
a.deepEqual((await notes({ host: 'x.dumperton.pages.dev' })).places, {}, 'test versions keep to themselves');
for (const bad of [['rating', 'yes'], ['code', 'throne'], ['nope', 'yes']]) a.equal((await report(1, ...bad)).status, 400);
a.equal((await call('POST', 'notes', { ids: ['node/1; DROP'] })).status, 400);
a.equal((await report(1, 'code', 'no', { headers: { Origin: 'https://elsewhere.example' } })).status, 403);

// photos: hidden until approved, hidden again when reported, up for good once kept after that
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), photos = async () => (await notes()).places[P].photos;
a.equal((await call('POST', `photo?place=${P}&name=Bar`, jpeg)).status, 200);
a.equal((await call('POST', `photo?place=${P}`, new Uint8Array([1, 2, 3, 4]))).status, 415);
a.equal((await call('POST', `photo?place=${P}`, new Uint8Array(700000).fill(255))).status, 413);
a.equal((await call('GET', 'review')).status, 401); a.equal((await call('GET', 'review', null, { key: 'wrong' })).status, 401);
const key = env.ADMIN_KEY, queue = async () => (await call('GET', 'review', null, { key })).data.photos;
const [{ id, name, reported }] = await queue(); a.equal(name, 'Bar'); a.equal(reported, false);
a.deepEqual(await photos(), []); a.equal((await call('GET', 'photo/' + id)).status, 401); a.deepEqual((await call('GET', 'photo/' + id, null, { key })).data, jpeg);
await call('POST', 'review', { id, keep: true }, { key });
a.deepEqual(await photos(), [id]); a.deepEqual((await call('GET', 'photo/' + id)).data, jpeg); a.equal((await queue()).length, 0);
await call('POST', 'flag', { id }); a.deepEqual(await photos(), []); a.equal((await queue())[0].reported, true);
await call('POST', 'review', { id, keep: true }, { key }); await call('POST', 'flag', { id });
a.deepEqual(await photos(), [id]); a.equal((await queue()).length, 1);
a.equal((await call('POST', 'review', { id, keep: false })).status, 401);
await call('POST', 'review', { id, keep: false }, { key }); a.deepEqual(await photos(), []); a.equal((await call('GET', 'photo/' + id)).status, 404);

// limits, and what happens before setup is finished
for (let i = 0; i < 10; i++) await call('POST', `photo?place=${P}`, jpeg, { ip: '2.2.2.2' });
a.equal((await call('POST', `photo?place=${P}`, jpeg, { ip: '2.2.2.2' })).status, 429);
for (let i = 0; i < 20; i++) await call('GET', 'review', null, { key: 'guess' + i, ip: '3.3.3.3' });
a.equal((await call('GET', 'review', null, { key, ip: '3.3.3.3' })).status, 429);
a.equal((await call('POST', 'notes', { ids: [] }, { on: {} })).status, 503);
a.equal((await call('POST', `photo?place=${P}`, jpeg, { on: { DB } })).status, 503); a.equal((await notes({ on: { DB } })).photos, false);
a.equal((await call('GET', 'constructor')).status, 404);
console.log('ok');
