const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mockFetch, fakeJava } = require('./fixtures');
const { Manager } = require('../src/core/manager');
const { Scheduler } = require('../src/core/scheduler');
const { Stats } = require('../src/core/stats');
const { Web } = require('../src/core/web');
const makeApi = require('../src/api');

const until = async (fn) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timed out'); };

async function setup() {
  const realFetch = global.fetch;
  mockFetch();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
  fakeJava(data);
  const m = new Manager(data);
  const stats = new Stats(m, 100), scheduler = new Scheduler(m, 100000), web = new Web(data);
  const api = makeApi(m, { stats, scheduler, web, trash() {}, openFolder() {}, pickFiles: async () => [] });
  const s = await api.create({ name: 'A', type: 'paper', version: '1.21.1', ram: 2, port: 25911, eula: true });
  const done = async () => { await m.stopAll(); stats.stop(); scheduler.stop(); await web.close(); global.fetch = realFetch; fs.rmSync(data, { recursive: true, force: true }); };
  const said = (text) => m.history(s.id).some((l) => l.includes(text));
  return { m, api, scheduler, web, id: s.id, done, said, realFetch };
}

test('schedules, stats and players', async () => {
  const { m, api, scheduler, id, done, said } = await setup();
  api.scheduleAdd(id, { on: 'join', action: 'command', command: 'say hi {player}' });
  api.scheduleAdd(id, { on: 'interval', value: '1', action: 'backup' });
  assert.throws(() => api.scheduleAdd(id, { on: 'daily', value: '9am', action: 'stop' }), /time/);
  await api.start(id);
  await until(() => said('Command received: say hi Steve'));
  await until(() => api.stats(id).length > 1 && api.stats(id).at(-1).mem > 0);
  await scheduler.tick(new Date(Date.now() + 61000));
  assert.strictEqual(api.backups(id).length, 1);
  api.playerAction(id, 'op', 'Steve');
  await until(() => said('Command received: op Steve'));
  assert.throws(() => api.playerAction(id, 'op', 'a b'), /valid/);
  await done();
});

test('restart after a crash, but not after stop', async () => {
  const { m, api, id, done, said } = await setup();
  api.saveSettings(id, { ...api.settings(id), autoRestart: true, keepBackups: 2 });
  await api.start(id);
  await until(() => m.view(id).state === 'running');
  api.command(id, 'crash');
  await until(() => said('Restarting after a crash') && m.view(id).state === 'running');
  api.stop(id);
  await until(() => m.view(id).state === 'stopped');
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual(m.view(id).state, 'stopped');
  for (let i = 0; i < 4; i++) await api.backup(id);
  assert.strictEqual(api.backups(id).length, 2);
  await done();
});

test('properties, duplicate and version change', async () => {
  const { m, api, id, done } = await setup();
  api.propsSave(id, { pvp: 'false', 'server-port': '25920' });
  assert.strictEqual(m.readProps(id).pvp, 'false');
  assert.strictEqual(m.view(id).port, 25920);
  const copy = api.duplicate(id);
  assert.notStrictEqual(copy.port, 25920);
  assert.strictEqual(api.list().length, 2);
  await api.changeVersion(id, '1.21.1');
  assert.strictEqual(m.view(id).state, 'stopped');
  await done();
});

test('remote access needs the password and blocks local actions', async () => {
  const { api, id, done, realFetch } = await setup();
  await assert.rejects(api.webSet({ enabled: true, port: 18931 }), /password/i);
  await assert.rejects(api.webSet({ enabled: true, port: 18931, password: 'short' }), /8/);
  await api.webSet({ enabled: true, port: 18931, password: 'correct horse' });
  const base = 'http://127.0.0.1:18931';
  const post = async (url, body, token) => { const r = await realFetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  assert.strictEqual((await post('/api/call', { name: 'list' })).status, 401);
  assert.strictEqual((await post('/api/login', { password: 'nope' })).status, 401);
  const { token } = await post('/api/login', { password: 'correct horse' });
  assert.strictEqual((await post('/api/call', { name: 'list' }, token)).value.length, 1);
  for (const name of ['webSet', 'openFolder', 'fileUpload', 'modsAdd', 'constructor']) {
    assert.match((await post('/api/call', { name, args: [id] }, token)).error, /Not available/, name);
  }
  assert.strictEqual((await realFetch(`${base}/..%2Fapi.js`)).status, 404);
  assert.strictEqual((await realFetch(`${base}/`)).status, 200);
  for (let i = 0; i < 5; i++) await post('/api/login', { password: 'nope' });
  assert.strictEqual((await post('/api/login', { password: 'correct horse' })).status, 429);
  await done();
});

test('console history carries the number of the last line', async () => {
  const { m, api, id, done } = await setup();
  const before = api.history(id).n;
  const seen = [];
  m.on('log', (e) => seen.push(e.n));
  m.log(id, 'next');
  assert.deepStrictEqual(seen, [before + 1]);
  assert.strictEqual(api.history(id).lines.at(-1), 'next');
  await done();
});
