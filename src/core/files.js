const fs = require('fs');
const path = require('path');
const { safeJoin } = require('./paths');
const LIMIT = 1024 * 1024;

function list(root, rel) {
  return fs.readdirSync(safeJoin(root, rel), { withFileTypes: true })
    .filter((e) => !e.isSymbolicLink() && e.name !== 'portal-host.json')
    .map((e) => ({ name: e.name, dir: e.isDirectory(), size: e.isDirectory() ? 0 : fs.statSync(safeJoin(root, path.join(rel, e.name))).size }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
}
function read(root, rel) {
  const f = safeJoin(root, rel);
  if (fs.statSync(f).size > LIMIT) throw new Error('That file is too large to edit here');
  const buf = fs.readFileSync(f);
  if (buf.includes(0)) throw new Error('That is not a text file');
  return buf.toString('utf8');
}
function entry(root, rel) {
  const f = safeJoin(root, rel);
  // Windows treats many spellings as the same file (capitals, trailing dots, short names, ":" streams).
  const base = path.basename(f).replace(/[. ]+$/, '').toLowerCase();
  if (f === path.resolve(root) || base.startsWith('portal-host') || /^portal~\d/.test(base) || base.includes(':')) throw new Error('That item cannot be changed');
  return f;
}
const write = (root, rel, body) => fs.writeFileSync(entry(root, rel), body);
const mkdir = (root, rel) => fs.mkdirSync(entry(root, rel));
function rename(root, rel, name) {
  if (!name || /[\\/]/.test(name)) throw new Error('Enter a name without slashes');
  const to = entry(root, path.join(path.dirname(rel), name));
  if (fs.existsSync(to)) throw new Error('That name is already used');
  fs.renameSync(entry(root, rel), to);
}
function add(root, rel, sources) {
  for (const src of sources) fs.copyFileSync(src, entry(root, path.join(rel, path.basename(src))));
}
module.exports = { list, read, write, mkdir, rename, add, entry };
