const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mockFetch, fakeJava } = require('./fixtures');
const { Manager } = require('../src/core/manager');
const makeApi = require('../src/api');
const { neoToMinecraft } = require('../src/core/versions');
const { safeJoin } = require('../src/core/paths');

const until = async (fn) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timed out'); };

test('NeoForge version numbers', () => {
  assert.strictEqual(neoToMinecraft('21.1.200'), '1.21.1');
  assert.strictEqual(neoToMinecraft('21.0.5-beta'), '1.21');
  assert.strictEqual(neoToMinecraft('26.1.0.5-beta'), '26.1');
  assert.strictEqual(neoToMinecraft('26.1.2.130'), '26.1.2');
});
test('paths cannot leave the server folder', () => {
  assert.throws(() => safeJoin('/srv/a', '../b'));
  assert.throws(() => safeJoin('/srv/a', 'x/../../b'));
});
test('create, run, mods, files, backup and restore', async () => {
  mockFetch();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
  fakeJava(data);
  const m = new Manager(data);
  const api = makeApi(m, { trash: (p) => fs.rmSync(p, { recursive: true }) });
  await assert.rejects(api.create({ name: 'x', type: 'paper', version: '1.21.1', eula: false }), /EULA/);
  for (const type of ['vanilla', 'paper']) await api.create({ name: type, type, version: '1.21.1', ram: 2, port: 25901, eula: true });
  const s = await api.create({ name: 'Fab', type: 'fabric', version: '1.21.1', ram: 2, port: 25900, eula: true });
  const id = s.id, level = path.join(m.dir(id), 'world', 'level.dat');

  assert.deepStrictEqual((await api.modsInstall(id, 'lithium')).sort(), ['fabric-api-1.0.jar', 'lithium-1.0.jar']);
  api.modsToggle(id, 'lithium-1.0.jar');
  assert.strictEqual(api.modsList(id).filter((x) => !x.enabled).length, 1);

  await api.start(id);
  await until(() => m.view(id).state === 'running' && m.view(id).players[0] === 'Steve');
  api.command(id, '/say hello');
  await until(() => m.history(id).some((l) => l.includes('Command received: say hello')));
  assert.throws(() => api.restore.length && m.mustBeStopped(id), /Stop/);
  const name = await api.backup(id);
  api.stop(id);
  await until(() => m.view(id).state === 'stopped');

  fs.writeFileSync(level, 'broken');
  await api.restore(id, name);
  assert.strictEqual(fs.readFileSync(level, 'utf8'), 'original');
  assert.strictEqual(api.backups(id).length, 2);

  api.fileWrite(id, 'notes.txt', 'hi');
  assert.strictEqual(api.fileRead(id, 'notes.txt'), 'hi');
  assert.throws(() => api.fileRead(id, '../../x'));
  assert.throws(() => api.fileWrite(id, 'portal-host.json', '{}'));
  api.remove(id);
  assert.strictEqual(api.list().length, 2);
  fs.rmSync(data, { recursive: true, force: true });
});
