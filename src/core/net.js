const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'PortalHost/0.1.0 (https://portal-three-jade.vercel.app)';

async function request(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) from ${new URL(url).host}`);
  return res;
}
const json = async (url) => (await request(url)).json();
const text = async (url) => (await request(url)).text();

// Streams to a .part file, checks the hash, then renames, so a broken download never looks finished.
async function download(url, dest, { algo, hash, onProgress } = {}) {
  const res = await request(url);
  const total = Number(res.headers.get('content-length')) || 0;
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const sum = algo ? crypto.createHash(algo) : null;
  let done = 0, last = -1;
  const meter = new Transform({
    transform(chunk, _enc, cb) {
      if (sum) sum.update(chunk);
      done += chunk.length;
      const pct = total ? Math.floor((done / total) * 100) : -1;
      if (onProgress && pct !== last) { last = pct; onProgress(pct); }
      cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(tmp));
    if (sum && hash && sum.digest('hex') !== hash.toLowerCase()) throw new Error('Downloaded file is damaged. Try again.');
    await fs.promises.rename(tmp, dest);
  } finally {
    await fs.promises.rm(tmp, { force: true });
  }
}
module.exports = { json, text, download };
