const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const yazl = require('yazl');
const { mockFetch, fakeJava } = require('./fixtures');
const { Manager } = require('../src/core/manager');
const upnp = require('../src/core/upnp');
const worlds = require('../src/core/worlds');
const { diagnose } = require('../src/core/doctor');

const until = async (fn) => { for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timed out'); };

async function router(ip, calls) {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET') return res.end('<root><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl</controlURL></service></root>');
    calls.push(req.headers.soapaction.split('#')[1].replace('"', ''));
    req.resume();
    req.on('end', () => res.end(`<NewExternalIPAddress>${ip}</NewExternalIPAddress>`));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('router port is opened and closed', async () => {
  const calls = [];
  const good = await router('203.0.113.7', calls);
  const opened = await upnp.open(25565, '192.168.1.5', async () => good.url);
  assert.strictEqual(opened.address, '203.0.113.7:25565');
  await opened.close();
  assert.deepStrictEqual(calls, ['AddPortMapping', 'GetExternalIPAddress', 'DeletePortMapping']);
  good.close();
  const cgnat = await router('100.72.0.1', []);
  await assert.rejects(upnp.open(25565, '192.168.1.5', async () => cgnat.url), /public address/);
  cgnat.close();
});

test('common failures are recognised', () => {
  assert.strictEqual(diagnose(['x', 'java.lang.OutOfMemoryError: Java heap space']).fix, 'memory');
  assert.strictEqual(diagnose(["[ERROR]: Could not load 'plugins/Bad.jar' in folder 'plugins'"]).file, 'Bad.jar');
  assert.strictEqual(diagnose(['Done (1s)! For help']), null);
});

test('port problem and fix, internet address, worlds', async () => {
  const realFetch = global.fetch;
  mockFetch();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
  fakeJava(data);
  const m = new Manager(data);
  let closed = 0;
  m.upnp = { open: async (port) => ({ address: `203.0.113.7:${port}`, close: async () => { closed++; } }) };
  const s = await m.create({ name: 'A', type: 'paper', version: '1.21.1', ram: 1, port: 25931, eula: true });
  await assert.rejects(m.create({ name: 'B', type: 'paper', version: '1.21.1', ram: 64 * 1024, port: 1, eula: true }).then(() => { if (os.totalmem() > 64e9) throw new Error('GB'); }), /GB/);
  const blocker = require('net').createServer();
  await new Promise((r) => blocker.listen(25931, r));
  await assert.rejects(m.start(s.id), /in use/);
  assert.strictEqual(m.view(s.id).problem.fix, 'port');
  await m.fix(s.id);
  assert.notStrictEqual(m.view(s.id).port, 25931);
  blocker.close();

  m.saveSettings(s.id, { ...m.settings(s.id), openInternet: true });
  await m.start(s.id);
  await until(() => m.view(s.id).state === 'running' && m.view(s.id).internet?.address);
  m.stop(s.id);
  await until(() => m.view(s.id).state === 'stopped');
  await m.portsClosed();
  assert.strictEqual(closed, 1);
  assert.strictEqual(m.view(s.id).problem, null);

  const file = path.join(data, 'My Base.zip');
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from('imported'), 'saves/base/level.dat');
  zip.end();
  await new Promise((r) => zip.outputStream.pipe(fs.createWriteStream(file)).on('close', r));
  assert.strictEqual(await worlds.importZip(m, s.id, file), 'My Base');
  assert.strictEqual(m.readProps(s.id)['level-name'], 'My Base');
  await assert.rejects(worlds.remove(m, s.id, 'My Base'), /Switch/);
  await worlds.remove(m, s.id, 'world');
  assert.deepStrictEqual(worlds.list(m, s.id).map((w) => w.name), ['My Base']);
  assert.throws(() => worlds.use(m, s.id, '../x'));
  global.fetch = realFetch;
  fs.rmSync(data, { recursive: true, force: true });
});
