const fs = require('fs');
const path = require('path');
const yazl = require('yazl');
const yauzl = require('yauzl');
const { pipeline } = require('stream/promises');
const { safeJoin } = require('./paths');

async function zipDir(root, dest, skip = () => false) {
  const zip = new yazl.ZipFile();
  const walk = async (rel) => {
    for (const e of await fs.promises.readdir(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip(r, e)) continue;
      if (e.isDirectory()) { zip.addEmptyDirectory(r); await walk(r); }
      else if (e.isFile()) zip.addFile(path.join(root, r), r);
    }
  };
  await walk('');
  zip.end();
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  try {
    await pipeline(zip.outputStream, fs.createWriteStream(dest + '.part'));
    await fs.promises.rename(dest + '.part', dest);
  } finally {
    await fs.promises.rm(dest + '.part', { force: true });
  }
}

async function unzip(file, dest) {
  const zip = await yauzl.openPromise(file);
  for await (const entry of zip.eachEntry()) {
    const out = safeJoin(dest, entry.fileName);
    if (entry.fileName.endsWith('/')) { await fs.promises.mkdir(out, { recursive: true }); continue; }
    await fs.promises.mkdir(path.dirname(out), { recursive: true });
    await pipeline(await zip.openReadStreamPromise(entry), fs.createWriteStream(out));
  }
}
module.exports = { zipDir, unzip };
