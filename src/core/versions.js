const path = require('path');
const net = require('./net');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const PAPER = 'https://fill.papermc.io/v3/projects/paper';
const FABRIC = 'https://meta.fabricmc.net/v2/versions';
const NEO_LIST = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge';
const NEO_FILES = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

// NeoForge 21.1.x is Minecraft 1.21.1; from 26 on it is year.drop.patch.build.
function neoToMinecraft(v) {
  const [a, b, c] = v.split(/[-+]/)[0].split('.').map(Number);
  if (a >= 26) return c ? `${a}.${b}.${c}` : `${a}.${b}`;
  if (a >= 20) return b ? `1.${a}.${b}` : `1.${a}`;
  return null;
}

const releases = async () => (await net.json(MANIFEST)).versions.filter((v) => v.type === 'release');

async function list(type) {
  const all = (await releases()).map((v) => v.id);
  if (type === 'vanilla') return all;
  let ok;
  if (type === 'paper') ok = new Set(Object.values((await net.json(PAPER)).versions).flat());
  else if (type === 'fabric') ok = new Set((await net.json(`${FABRIC}/game`)).map((v) => v.version));
  else if (type === 'neoforge') ok = new Set((await net.json(NEO_LIST)).versions.map(neoToMinecraft));
  else throw new Error('Unknown server type');
  return all.filter((v) => ok.has(v));
}

async function mojang(mc) {
  const entry = (await releases()).find((v) => v.id === mc);
  if (!entry) throw new Error(`Minecraft ${mc} was not found`);
  return net.json(entry.url);
}
const javaFor = async (mc) => (await mojang(mc)).javaVersion?.majorVersion || 8;

// Downloads the server software into dir and returns how to launch it.
async function install(type, mc, dir, java, { onProgress, onLog, run }) {
  const jar = path.join(dir, 'server.jar');
  if (type === 'vanilla') {
    const d = (await mojang(mc)).downloads.server;
    if (!d) throw new Error(`Minecraft ${mc} has no server download`);
    await net.download(d.url, jar, { algo: 'sha1', hash: d.sha1, onProgress });
    return { jar: 'server.jar' };
  }
  if (type === 'paper') {
    const builds = await net.json(`${PAPER}/versions/${mc}/builds`);
    const newest = [...builds].sort((a, b) => b.id - a.id);
    const build = newest.find((b) => b.channel === 'STABLE') || newest[0];
    if (!build) throw new Error(`Paper has no build for ${mc}`);
    const d = build.downloads['server:default'];
    await net.download(d.url, jar, { algo: 'sha256', hash: d.checksums?.sha256, onProgress });
    return { jar: 'server.jar' };
  }
  if (type === 'fabric') {
    const loaders = await net.json(`${FABRIC}/loader/${mc}`);
    const loader = (loaders.find((l) => l.loader.stable) || loaders[0])?.loader.version;
    const installers = await net.json(`${FABRIC}/installer`);
    const installer = (installers.find((i) => i.stable) || installers[0])?.version;
    if (!loader || !installer) throw new Error(`Fabric does not support ${mc}`);
    await net.download(`${FABRIC}/loader/${mc}/${loader}/${installer}/server/jar`, jar, { onProgress });
    return { jar: 'server.jar' };
  }
  if (type === 'neoforge') {
    const found = (await net.json(NEO_LIST)).versions.filter((v) => neoToMinecraft(v) === mc);
    const stable = found.filter((v) => !v.includes('-'));
    const version = (stable.length ? stable : found)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
    if (!version) throw new Error(`NeoForge does not support ${mc}`);
    const installer = path.join(dir, 'neoforge-installer.jar');
    await net.download(`${NEO_FILES}/${version}/neoforge-${version}-installer.jar`, installer, { onProgress });
    onLog('Installing NeoForge...');
    await run(java, ['-jar', 'neoforge-installer.jar', '--installServer'], dir, onLog);
    require('fs').rmSync(installer, { force: true });
    const os = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
    return { argsFile: `libraries/net/neoforged/neoforge/${version}/${os}` };
  }
  throw new Error('Unknown server type');
}
module.exports = { list, install, javaFor, neoToMinecraft };
