const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const upnp = require('../src/core/upnp');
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

// A request to the panel: https, with the certificate the PC made for itself.
const request = (port, url, { method = 'GET', body, token, protocol = https } = {}) => new Promise((resolve, reject) => {
  const req = protocol.request({ host: '127.0.0.1', port, path: url, method, rejectUnauthorized: false, agent: false, headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => {
    let text = '';
    res.on('data', (c) => { text += c; });
    res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch { /* a page */ } resolve({ ...json, status: res.statusCode, headers: res.headers }); });
  });
  req.on('error', reject);
  req.end(body && JSON.stringify(body));
});
const client = (port) => ({
  post: (url, body, token) => request(port, url, { method: 'POST', body, token }),
  call: (token, name, ...args) => request(port, '/api/call', { method: 'POST', body: { name, args }, token }),
});

test('remote access is https, needs the password and blocks local actions', async () => {
  const { api, web, id, done } = await setup();
  await assert.rejects(api.webSet({ enabled: true, port: 18931 }), /password/i);
  await assert.rejects(api.webSet({ enabled: true, port: 18931, password: 'short' }), /8/);
  await api.webSet({ enabled: true, port: 18931, password: 'correct horse' });
  const { post, call } = client(18931);
  assert.match(api.webGet().fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  const plain = await request(18931, '/', { protocol: http });
  assert.strictEqual(plain.status, 301);
  assert.strictEqual(plain.headers.location, 'https://127.0.0.1:18931/');
  assert.strictEqual((await call('', 'list')).status, 401);
  assert.strictEqual((await post('/api/login', { password: 'nope' })).status, 401);
  assert.strictEqual((await post('/api/login', { password: 'x'.repeat(5000) })).status, 413);
  const { token } = await post('/api/login', { password: 'correct horse' });
  assert.strictEqual((await call(token, 'list')).value.length, 1);
  for (const name of ['webSet', 'webGet', 'webSignOut', 'openFolder', 'fileUpload', 'modsAdd', 'appPickCopy', 'constructor']) {
    assert.match((await call(token, name, id)).error, /Not available/, name);
  }
  // Java flags can only be changed at the PC.
  await call(token, 'saveSettings', id, { ...api.settings(id), flags: '-XX:OnOutOfMemoryError=calc' });
  assert.strictEqual(api.settings(id).flags, '');
  for (const name of ['portal-host.json', 'Portal-Host.JSON', 'portal-host.json.', 'PORTAL~1.JSO', 'portal-host.json::$DATA']) {
    assert.match((await call(token, 'fileWrite', id, name, '{}')).error, /cannot be changed/, name);
  }
  assert.strictEqual((await request(18931, '/..%2Fapi.js')).status, 404);
  assert.strictEqual((await request(18931, '/')).status, 200);
  api.webSignOut();
  assert.strictEqual((await call(token, 'list')).status, 401);
  for (let i = 0; i < 5; i++) await post('/api/login', { password: 'nope' });
  assert.strictEqual((await post('/api/login', { password: 'correct horse' })).status, 429);
  assert.deepStrictEqual(web.signins.slice(0, 2).map((s) => s.ok), [false, false]);
  await done();
});

test('outside the home network: off unless allowed, router port opened and closed, changes limited', async () => {
  const { api, web, id, done } = await setup();
  const realOpen = upnp.open;
  let closed = 0;
  upnp.open = async (port) => ({ address: `203.0.113.7:${port}`, close: async () => { closed++; } });
  web.isHome = () => false; // every visitor now counts as being outside
  await assert.rejects(api.webSet({ enabled: true, port: 18932, password: 'eightchr', internet: true }), /12/);
  await api.webSet({ enabled: true, port: 18932, password: 'correct horse battery' });
  const { post, call } = client(18932);
  await assert.rejects(post('/api/login', { password: 'correct horse battery' }));
  await api.webSet({ enabled: true, port: 18932, internet: true });
  assert.strictEqual(api.webGet().publicAddress, '203.0.113.7:18932');
  assert.ok(web.reachableFromOutside());
  const { token } = await post('/api/login', { password: 'correct horse battery' });
  assert.match((await call(token, 'fileWrite', id, 'a.txt', 'x')).error, /turned off/);
  await api.webSet({ enabled: true, port: 18932, internet: true, changes: true });
  assert.strictEqual((await call(token, 'fileWrite', id, 'a.txt', 'x')).error, undefined);
  assert.ok(closed >= 1);
  upnp.open = async () => { throw new Error('No router answered'); };
  await api.webSet({ enabled: true, port: 18932, internet: true });
  assert.strictEqual(api.webGet().routerError, 'No router answered');
  // Thirty wrong tries from outside pause sign-ins from every address.
  for (let i = 0; i < 30; i++) web.outsideFails.push(Date.now());
  assert.strictEqual((await post('/api/login', { password: 'correct horse battery' })).status, 429);
  upnp.open = realOpen;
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
