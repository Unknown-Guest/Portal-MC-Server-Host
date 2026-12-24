const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mockFetch, fakeJava } = require('./fixtures');
const { Manager } = require('../src/core/manager');
const { Scheduler } = require('../src/core/scheduler');

async function setup() {
  const realFetch = global.fetch;
  mockFetch();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
  fakeJava(data);
  const m = new Manager(data);
  const s = await m.create({ name: 'A', type: 'paper', version: '1.21.1', ram: 1, port: 25941, eula: true });
  return { m, data, id: s.id, done: () => { global.fetch = realFetch; fs.rmSync(data, { recursive: true, force: true }); } };
}
const ordinary = (m, id) => m.backups(id).filter((b) => !b.keep).length;

test('favourites are never overwritten and do not count', async () => {
  const { m, id, done } = await setup();
  assert.strictEqual(m.config(id).keepBackups, 7);
  assert.strictEqual(m.config(id).schedules[0].action, 'backup');
  m.setKeepCount(id, 2);
  const first = m.favourite(id, await m.backup(id), true);
  for (let i = 0; i < 4; i++) await m.backup(id);
  assert.strictEqual(ordinary(m, id), 2);
  assert.ok(m.backups(id).some((b) => b.name === first));
  assert.throws(() => m.deleteBackup(id, first), /favourites/);
  assert.throws(() => m.favourite(id, '../x.zip', true), /Unknown/);
  await m.restore(id, first);
  assert.strictEqual(ordinary(m, id), 2);
  m.remove(id);
  assert.ok(fs.existsSync(path.join(data0(m), `A ${id}`, first)));
  done();
});
const data0 = (m) => path.join(m.dataDir, 'kept');

test('second folder gets copies, and a missing drive does not stop backups', async () => {
  const { m, id, done } = await setup();
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-copy-'));
  m.saveAppSettings({ backupCopy: other });
  m.setKeepCount(id, 1);
  const kept = m.favourite(id, await m.backup(id), true);
  await m.backup(id);
  const last = await m.backup(id);
  assert.deepStrictEqual(fs.readdirSync(path.join(other, `A ${id}`)).sort(), [kept, last].sort());
  fs.rmSync(other, { recursive: true });
  await m.backup(id);
  assert.ok(!fs.existsSync(other));
  assert.ok(m.history(id).some((l) => l.includes('Second backup copy failed')));
  done();
});

test('scheduled backups skip a server that has not run', async () => {
  const { m, id, done } = await setup();
  const scheduler = new Scheduler(m, 100000);
  const task = m.config(id).schedules[0];
  await scheduler.run(id, task);
  await scheduler.run(id, task);
  assert.strictEqual(m.backups(id).length, 1);
  m.save({ ...m.config(id), lastRun: Date.now() + 1 });
  await scheduler.run(id, task);
  assert.strictEqual(m.backups(id).length, 2);
  scheduler.stop();
  done();
});
