// Everyone who has ever played on a server. Kept outside the server folder, so restoring a backup does not forget anyone.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const JOIN = /^\[[^\]]*\](?: \[[^\]]*\])*: (\w{1,16}) (?:joined|left) the game\r?$/;
const file = (dataDir, id) => path.join(dataDir, 'players', `${id}.json`);
const json = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

function save(dataDir, id, data) {
  fs.mkdirSync(path.join(dataDir, 'players'), { recursive: true });
  fs.writeFileSync(file(dataDir, id), JSON.stringify(data));
}
function record(dataDir, id, name, time = Date.now()) {
  const data = json(file(dataDir, id), { seen: {} });
  data.seen[name] = Math.max(time, data.seen[name] || 0);
  save(dataDir, id, data);
}
// Players from before this was recorded: the server's logs, and saved player data matched to a name.
function past(dir) {
  const found = {};
  const add = (name, time) => { found[name] = Math.max(time, found[name] || 0); };
  const logs = path.join(dir, 'logs');
  for (const f of list(logs).filter((n) => /\.log(\.gz)?$/.test(n))) {
    try {
      const full = path.join(logs, f), raw = fs.readFileSync(full), time = fs.statSync(full).mtimeMs;
      for (const line of (f.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString().split('\n')) {
        const m = line.match(JOIN);
        if (m) add(m[1], time);
      }
    } catch { /* a damaged log is skipped */ }
  }
  const names = new Map(json(path.join(dir, 'usercache.json'), []).map((p) => [p.uuid, p.name]));
  for (const world of list(dir)) {
    for (const sub of ['playerdata', path.join('players', 'data')]) {
      for (const f of list(path.join(dir, world, sub)).filter((n) => n.endsWith('.dat'))) {
        const name = names.get(f.slice(0, -4));
        if (name) add(name, fs.statSync(path.join(dir, world, sub, f)).mtimeMs);
      }
    }
  }
  return found;
}
// name -> when they were last seen
function everyone(dataDir, id, dir) {
  const data = json(file(dataDir, id), { seen: {} });
  if (!data.seeded) {
    for (const [name, time] of Object.entries(past(dir))) data.seen[name] = Math.max(time, data.seen[name] || 0);
    data.seeded = true;
    save(dataDir, id, data);
  }
  return data.seen;
}
const forget = (dataDir, id) => fs.rmSync(file(dataDir, id), { force: true });
const copy = (dataDir, from, to) => { if (fs.existsSync(file(dataDir, from))) fs.copyFileSync(file(dataDir, from), file(dataDir, to)); };
module.exports = { record, everyone, forget, copy };
