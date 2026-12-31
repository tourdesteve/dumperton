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
const env = { DB };
async function call(method, path, body, { host = 'dumperton.com', ip = '1.1.1.1', headers = {}, on = env } = {}) {
  const request = new Request(`https://${host}/api/${path}`, { method, body: body && JSON.stringify(body), headers: { 'CF-Connecting-IP': ip, ...headers } });
  const r = await onRequest({ request, env: on, params: { path: path.split('/') } });
  return { status: r.status, data: await r.json() };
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

// limits, and what happens before setup is finished
for (let i = 0; i < 100; i++) await report(9, 'rating', 'job', { ip: '2.2.2.2' });
a.equal((await report(9, 'rating', 'job', { ip: '2.2.2.2' })).status, 429); a.equal((await report(8, 'rating', 'job', { ip: '3.3.3.3' })).status, 200);
a.equal((await call('POST', 'notes', { ids: [] }, { on: {} })).status, 503);
a.equal((await call('GET', 'constructor')).status, 404);
console.log('ok');
