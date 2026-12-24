// Stand-ins for the download services and Java, so tests run offline.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jar = Buffer.from('fake jar');
const hex = (a) => crypto.createHash(a).update(jar).digest('hex');
const mods = [
  ['lithium', 'Lithium', 'General-purpose server optimisation mod'],
  ['fabric-api', 'Fabric API', 'Core library used by most Fabric mods'],
  ['essentials', 'EssentialsX', 'Homes, warps and other basics'],
];
function mockFetch() {
  global.fetch = async (url) => {
    const u = new URL(url), p = u.pathname;
    const send = (b) => new Response(Buffer.isBuffer(b) ? b : JSON.stringify(b), { headers: Buffer.isBuffer(b) ? { 'content-length': String(b.length) } : {} });
    if (p.endsWith('version_manifest_v2.json')) return send({ versions: [{ id: '1.21.1', type: 'release', url: 'https://x.test/v.json' }] });
    if (p === '/v.json') return send({ javaVersion: { majorVersion: 21 }, downloads: { server: { url: 'https://x.test/server.jar', sha1: hex('sha1') } } });
    if (p === '/v3/projects/paper') return send({ versions: { 1.21: ['1.21.1'] } });
    if (p.endsWith('/builds')) return send([{ id: 5, channel: 'STABLE', downloads: { 'server:default': { url: 'https://x.test/paper.jar', checksums: { sha256: hex('sha256') } } } }]);
    if (p === '/v2/versions/game') return send([{ version: '1.21.1' }]);
    if (p === '/v2/versions/loader/1.21.1') return send([{ loader: { version: '0.16.0', stable: true } }]);
    if (p === '/v2/versions/installer') return send([{ version: '1.0.1', stable: true }]);
    if (p === '/v2/search') return send({ hits: mods.map(([project_id, title, description]) => ({ project_id, title, description })) });
    const m = p.match(/^\/v2\/project\/([^/]+)\/version$/);
    if (m) return send([{ version_type: 'release', files: [{ url: 'https://x.test/mod.jar', filename: `${m[1]}-1.0.jar`, hashes: { sha512: hex('sha512') } }],
      dependencies: m[1] === 'lithium' ? [{ dependency_type: 'required', project_id: 'fabric-api' }] : [] }]);
    if (p.endsWith('.jar') || p.endsWith('/server/jar')) return send(jar);
    return new Response('', { status: 404 });
  };
}
function fakeJava(dataDir) {
  const bin = path.join(dataDir, 'java', '21', 'fake', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'java'), `#!/usr/bin/env node
const fs = require('fs');
const say = (m) => console.log('[14:20:00] [Server thread/INFO]: ' + m);
fs.mkdirSync('world', { recursive: true });
if (!fs.existsSync('world/level.dat')) fs.writeFileSync('world/level.dat', 'original');
say('Starting minecraft server version 1.21.1');
say('Preparing level "world"');
setTimeout(() => { say('Done (3.214s)! For help, type "help"'); say('Steve joined the game'); say('<Steve> hi all'); }, 200);
require('readline').createInterface({ input: process.stdin }).on('line', (l) => {
  if (l === 'stop') { say('Stopping the server'); process.exit(0); }
  else if (l === 'crash') process.exit(1);
  else if (l.startsWith('save-all')) say('Saved the game');
  else say('Command received: ' + l);
});
`, { mode: 0o755 });
}
module.exports = { mockFetch, fakeJava };
