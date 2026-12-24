const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const net = require('./net');
const { unzip } = require('./zip');

function run(cmd, args, cwd, onLine = () => {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true });
    const feed = (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(onLine);
    p.stdout.on('data', feed);
    p.stderr.on('data', feed);
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(`${path.basename(cmd)} stopped with code ${code}`)) : resolve()));
  });
}

function findJava(dir) {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  if (!fs.existsSync(dir)) return null;
  for (const name of fs.readdirSync(dir)) {
    for (const rel of [['bin', exe], ['Contents', 'Home', 'bin', exe]]) {
      const p = path.join(dir, name, ...rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// Uses the app's own copy of Java, downloading it from Adoptium the first time.
async function ensureJava(dataDir, major, { onProgress, onLog } = {}) {
  const dir = path.join(dataDir, 'java', String(major));
  const have = findJava(dir);
  if (have) return have;
  const os = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  const archive = path.join(dataDir, 'java', `jre-${major}.${os === 'windows' ? 'zip' : 'tar.gz'}`);
  onLog?.(`Downloading Java ${major}...`);
  await net.download(`https://api.adoptium.net/v3/binary/latest/${major}/ga/${os}/${arch}/jre/hotspot/normal/eclipse`, archive, { onProgress });
  await fs.promises.rm(dir, { recursive: true, force: true });
  await fs.promises.mkdir(dir, { recursive: true });
  if (os === 'windows') await unzip(archive, dir);
  else await run('tar', ['-xzf', archive, '-C', dir]);
  await fs.promises.rm(archive, { force: true });
  const exe = findJava(dir);
  if (!exe) throw new Error(`Java ${major} could not be set up`);
  return exe;
}
module.exports = { ensureJava, run };
