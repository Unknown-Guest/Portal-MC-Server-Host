const fs = require('fs');
const path = require('path');
const { unzip } = require('./zip');
const { safeJoin } = require('./paths');

const NAME = /^[\w \-]{1,40}$/;
const SIDE = /_(nether|the_end)$/; // Paper keeps these beside the main world.
const current = (m, id) => m.readProps(id)['level-name'] || 'world';
const isWorld = (dir) => fs.existsSync(path.join(dir, 'level.dat'));

function list(m, id) {
  const root = m.dir(id), active = current(m, id);
  const names = fs.readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !SIDE.test(e.name) && isWorld(path.join(root, e.name))).map((e) => e.name);
  // A new world is only generated on the next start.
  if (!names.includes(active)) names.push(active);
  return names.sort().map((name) => ({ name, active: name === active, made: isWorld(path.join(root, name)) }));
}
function check(name) {
  if (!NAME.test(name) || SIDE.test(name) || /^(mods|plugins|libraries|config|logs|cache|versions)$/i.test(name)) throw new Error('Use letters, numbers, spaces or dashes');
  return name;
}
function use(m, id, name) {
  m.mustBeStopped(id);
  m.writeProps(id, { 'level-name': check(name) });
}
async function remove(m, id, name) {
  m.mustBeStopped(id);
  check(name);
  if (name === current(m, id)) throw new Error('Switch to another world first');
  await m.backup(id);
  for (const n of [name, `${name}_nether`, `${name}_the_end`]) fs.rmSync(safeJoin(m.dir(id), n), { recursive: true, force: true });
}

// Finds the folder holding level.dat, a few levels down at most.
function find(dir, depth = 0) {
  if (isWorld(dir)) return dir;
  if (depth >= 3) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || /DIM-?1$/.test(e.name) || SIDE.test(e.name)) continue;
    const hit = find(path.join(dir, e.name), depth + 1);
    if (hit) return hit;
  }
  return null;
}
// Copies a world from a .zip into the server and switches to it.
async function importZip(m, id, file) {
  m.mustBeStopped(id);
  const tmp = path.join(m.dataDir, `import-${id}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    await unzip(file, tmp);
    const found = find(tmp);
    if (!found) throw new Error('No world was found in that file');
    const base = (path.basename(file, '.zip').replace(/[^\w \-]/g, ' ').replace(SIDE, '').trim() || 'world').slice(0, 36);
    let name = base;
    for (let n = 2; fs.existsSync(path.join(m.dir(id), name)) || /^(mods|plugins|libraries|config|logs|cache|versions)$/i.test(name); n++) name = `${base} ${n}`;
    fs.cpSync(found, path.join(m.dir(id), name), { recursive: true });
    for (const side of ['_nether', '_the_end']) {
      const from = found + side;
      if (found !== tmp && fs.existsSync(from)) fs.cpSync(from, path.join(m.dir(id), name + side), { recursive: true });
    }
    use(m, id, name);
    return name;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
module.exports = { list, use, remove, importZip };
