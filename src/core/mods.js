const fs = require('fs');
const path = require('path');
const net = require('./net');
const { safeJoin } = require('./paths');

const API = 'https://api.modrinth.com/v2';
const folderFor = (type) => ({ paper: 'plugins', fabric: 'mods', neoforge: 'mods' })[type];
const loadersFor = (type) => (type === 'paper' ? ['paper', 'spigot', 'bukkit'] : [type]);

function folder(root, cfg) {
  const name = folderFor(cfg.type);
  if (!name) throw new Error('Vanilla servers do not take mods or plugins');
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const list = (root, cfg) => fs.readdirSync(folder(root, cfg))
  .filter((f) => /\.jar(\.disabled)?$/.test(f))
  .map((file) => ({ file, name: file.replace(/\.jar(\.disabled)?$/, ''), enabled: file.endsWith('.jar') }));

async function search(cfg, query) {
  const facets = [loadersFor(cfg.type).map((l) => `categories:${l}`), [`versions:${cfg.version}`], ['server_side:required', 'server_side:optional']];
  const url = `${API}/search?limit=20&query=${encodeURIComponent(query)}&facets=${encodeURIComponent(JSON.stringify(facets))}`;
  return (await net.json(url)).hits.map((h) => ({ id: h.project_id, title: h.title, summary: h.description, icon: h.icon_url, downloads: h.downloads }));
}

// Installs a project plus everything it says it requires.
async function install(root, cfg, projectId, onProgress, seen = new Set()) {
  if (seen.has(projectId)) return [];
  seen.add(projectId);
  const q = `loaders=${encodeURIComponent(JSON.stringify(loadersFor(cfg.type)))}&game_versions=${encodeURIComponent(JSON.stringify([cfg.version]))}`;
  const all = await net.json(`${API}/project/${encodeURIComponent(projectId)}/version?${q}`);
  const version = all.find((v) => v.version_type === 'release') || all[0];
  if (!version) throw new Error(`No version of a required file supports ${cfg.version}`);
  const file = version.files.find((f) => f.primary) || version.files[0];
  const dir = folder(root, cfg);
  const dest = safeJoin(dir, path.basename(file.filename));
  const added = [];
  for (const dep of version.dependencies || []) {
    if (dep.dependency_type === 'required' && dep.project_id) added.push(...await install(root, cfg, dep.project_id, onProgress, seen));
  }
  if (!fs.existsSync(dest) && !fs.existsSync(dest + '.disabled')) {
    await net.download(file.url, dest, { algo: 'sha512', hash: file.hashes?.sha512, onProgress });
    added.push(path.basename(dest));
  }
  return added;
}
function toggle(root, cfg, file) {
  const from = safeJoin(folder(root, cfg), file);
  fs.renameSync(from, file.endsWith('.disabled') ? from.slice(0, -'.disabled'.length) : from + '.disabled');
}
const remove = (root, cfg, file) => fs.rmSync(safeJoin(folder(root, cfg), file));
module.exports = { folder, folderFor, list, search, install, toggle, remove };
