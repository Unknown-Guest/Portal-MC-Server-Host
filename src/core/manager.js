const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const net = require('net');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const versions = require('./versions');
const { ensureJava, run } = require('./java');
const { zipDir, unzip } = require('./zip');
const { safeJoin } = require('./paths');
const upnp = require('./upnp');
const history = require('./history');
const { diagnose } = require('./doctor');

const lanAddress = () => Object.values(os.networkInterfaces()).flat()
  .find((i) => i && i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, () => s.close(() => resolve(true)));
  });
}

class Manager extends EventEmitter {
  constructor(dataDir) {
    super();
    this.dataDir = dataDir;
    this.root = path.join(dataDir, 'servers');
    this.live = new Map(); // id -> { proc, state, players, log }
    this.upnp = upnp;
    fs.mkdirSync(this.root, { recursive: true });
  }
  dir(id) {
    if (!/^[a-f0-9]{8}$/.test(id)) throw new Error('Unknown server');
    return path.join(this.root, id);
  }
  backupDir(id) { this.dir(id); return path.join(this.dataDir, 'backups', id); }
  config(id) { return JSON.parse(fs.readFileSync(path.join(this.dir(id), 'portal-host.json'), 'utf8')); }
  save(cfg) { fs.writeFileSync(path.join(this.dir(cfg.id), 'portal-host.json'), JSON.stringify(cfg, null, 2)); }
  entry(id) {
    if (!this.live.has(id)) this.live.set(id, { proc: null, state: 'stopped', players: new Set(), log: [] });
    return this.live.get(id);
  }
  lanAddress() { return lanAddress(); }
  view(id) {
    const cfg = this.config(id), e = this.entry(id);
    return { ...cfg, internet: e.internet || null, problem: e.problem || null, state: e.state, started: e.started || null, players: [...e.players], address: `${lanAddress()}:${cfg.port}` };
  }
  list() {
    return fs.readdirSync(this.root)
      .filter((id) => fs.existsSync(path.join(this.root, id, 'portal-host.json')))
      .map((id) => this.view(id))
      .sort((a, b) => a.created - b.created);
  }
  setState(id, state) {
    const e = this.entry(id);
    const was = e.state;
    e.state = state;
    if (state === 'stopped') { e.players.clear(); e.started = null; }
    if (was !== state && state === 'starting') e.problem = null;
    if (was !== state && state === 'starting') this.openPort(id);
    if (was !== state && state === 'stopped') this.closePort(id);
    if (was !== state && state === 'running') this.trigger(id, 'started');
    if (was !== state && state === 'stopped') this.trigger(id, 'stopped');
    this.emit('status', { id, state, players: [...e.players] });
  }
  async openPort(id) {
    const e = this.entry(id);
    let cfg;
    try { cfg = this.config(id); } catch { return; }
    if (!cfg.openInternet) return;
    const ticket = (e.ticket = (e.ticket || 0) + 1);
    e.internet = { text: 'Opening port...' };
    try {
      const opened = await this.upnp.open(cfg.port, lanAddress());
      // The server may have stopped while the router was answering.
      if (e.ticket !== ticket) return void opened.close().catch(() => {});
      e.mapping = opened;
      e.internet = { address: opened.address };
      this.log(id, `Open to the internet at ${opened.address}`);
    } catch (err) {
      if (e.ticket !== ticket) return;
      e.internet = { text: err.message };
      this.log(id, `Internet access failed: ${err.message}`);
    }
    this.setState(id, e.state);
  }
  closePort(id) {
    const e = this.entry(id);
    e.ticket = (e.ticket || 0) + 1;
    e.internet = null;
    const mapping = e.mapping;
    e.mapping = null;
    e.closing = mapping ? mapping.close().catch(() => {}) : null;
  }
  checkMemory(ram) {
    const total = Math.floor(os.totalmem() / 1073741824);
    if (ram > Math.max(1, total)) throw new Error(`This PC has ${total} GB of memory`);
  }
  async fix(id) {
    const e = this.entry(id), p = e.problem;
    if (!p?.fix) return;
    this.mustBeStopped(id);
    const cfg = this.config(id);
    if (p.fix === 'port') {
      let port = cfg.port + 1;
      const used = this.list().map((s) => s.port);
      while (used.includes(port) || !(await portFree(port))) port++;
      this.save({ ...cfg, port });
      this.writeProps(id, { 'server-port': port });
    } else if (p.fix === 'memory') {
      this.checkMemory(cfg.ram + 2);
      this.save({ ...cfg, ram: cfg.ram + 2 });
    } else if (p.fix === 'lessMemory') {
      this.save({ ...cfg, ram: Math.max(1, Math.min(cfg.ram - 1, Math.floor(os.totalmem() / 2147483648))) });
    } else if (p.fix === 'flags') {
      this.save({ ...cfg, flags: '' });
    } else if (p.fix === 'disable') {
      const jar = safeJoin(path.join(this.dir(id), 'plugins'), p.file);
      fs.renameSync(jar, `${jar}.disabled`);
    }
    e.problem = null;
  }
  trigger(id, type, player) { this.emit('trigger', { id, type, player }); }
  log(id, line) {
    const e = this.entry(id);
    e.log.push(line);
    e.n = (e.n || 0) + 1;
    if (e.log.length > 1000) e.log.shift();
    this.emit('log', { id, line, n: e.n });
  }
  history(id) { return this.entry(id).log; }
  logCount(id) { return this.entry(id).n || 0; }

  readProps(id) {
    const f = path.join(this.dir(id), 'server.properties');
    const out = {};
    if (!fs.existsSync(f)) return out;
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0 && !line.startsWith('#')) out[line.slice(0, i)] = line.slice(i + 1);
    }
    return out;
  }
  writeProps(id, changes) {
    const props = { ...this.readProps(id), ...changes };
    const body = Object.entries(props).map(([k, v]) => `${k}=${String(v).replace(/[\r\n]+/g, ' ')}`).join('\n') + '\n';
    fs.writeFileSync(path.join(this.dir(id), 'server.properties'), body);
  }
  settings(id) {
    const c = this.config(id);
    return { name: c.name, ram: c.ram, port: c.port, autoStart: !!c.autoStart, autoRestart: !!c.autoRestart, openInternet: !!c.openInternet, keepBackups: c.keepBackups || 0, flags: c.flags || '' };
  }
  saveSettings(id, s) {
    const cfg = this.config(id);
    Object.assign(cfg, {
      name: String(s.name || '').trim().slice(0, 40) || cfg.name,
      ram: clamp(s.ram, 1, 64), port: clamp(s.port, 1024, 65535),
      autoStart: !!s.autoStart, autoRestart: !!s.autoRestart, openInternet: !!s.openInternet,
      keepBackups: clamp(s.keepBackups, 0, 500), flags: String(s.flags || '').trim(),
    });
    this.save(cfg);
    this.writeProps(id, { 'server-port': cfg.port });
  }
  // server.properties is only changed while stopped, because the server rewrites it.
  saveProps(id, changes) {
    this.mustBeStopped(id);
    const clean = Object.fromEntries(Object.entries(changes).filter(([k]) => /^[a-z0-9.\-]+$/i.test(k)));
    this.writeProps(id, clean);
    if (clean['server-port']) { const cfg = this.config(id); cfg.port = clamp(clean['server-port'], 1024, 65535); this.save(cfg); }
  }
  async restart(id) {
    const e = this.entry(id);
    if (e.proc) {
      const closed = new Promise((r) => e.proc.once('close', r));
      this.stop(id);
      await closed;
    }
    await this.start(id);
  }
  async changeVersion(id, version) {
    this.mustBeStopped(id);
    const cfg = this.config(id), dir = this.dir(id);
    this.setState(id, 'updating');
    try {
      await this.backup(id, true);
      const onProgress = (pct) => this.emit('progress', { id, pct });
      const onLog = (line) => { this.log(id, line); this.emit('progress', { id, line }); };
      const major = await versions.javaFor(version);
      const java = await ensureJava(this.dataDir, major, { onProgress, onLog });
      onLog(`Downloading ${cfg.type} ${version}...`);
      const launch = await versions.install(cfg.type, version, dir, java, { onProgress, onLog, run });
      delete cfg.jar; delete cfg.argsFile;
      this.save({ ...cfg, ...launch, version, java: major });
    } finally {
      this.setState(id, 'stopped');
    }
  }
  duplicate(id) {
    this.mustBeStopped(id);
    const copy = crypto.randomBytes(4).toString('hex');
    fs.cpSync(this.dir(id), this.dir(copy), { recursive: true });
    const used = this.list().filter((s) => s.id !== copy).map((s) => s.port);
    let port = 25565;
    while (used.includes(port)) port++;
    const cfg = this.config(id);
    this.save({ ...cfg, id: copy, name: `${cfg.name} copy`.slice(0, 40), port, created: Date.now(), autoStart: false });
    this.writeProps(copy, { 'server-port': port });
    history.copy(this.dataDir, id, copy);
    return this.view(copy);
  }

  async create({ name, type, version, ram, port, eula }) {
    if (!String(name || '').trim()) throw new Error('Enter a server name');
    this.checkMemory(clamp(ram, 1, 64));
    if (!eula) throw new Error('The Minecraft EULA must be accepted');
    const id = crypto.randomBytes(4).toString('hex');
    const dir = this.dir(id);
    fs.mkdirSync(dir, { recursive: true });
    const onProgress = (pct) => this.emit('progress', { id, pct });
    const onLog = (line) => { this.log(id, line); this.emit('progress', { id, line }); };
    try {
      const major = await versions.javaFor(version);
      const java = await ensureJava(this.dataDir, major, { onProgress, onLog });
      onLog(`Downloading ${type} ${version}...`);
      const launch = await versions.install(type, version, dir, java, { onProgress, onLog, run });
      const cfg = { id, name: name.trim().slice(0, 40), type, version, java: major, ram: clamp(ram, 1, 64), port: clamp(port, 1024, 65535), created: Date.now(), ...launch,
        keepBackups: 7, schedules: [{ id: crypto.randomBytes(4).toString('hex'), on: 'daily', value: '04:00', action: 'backup', command: '', enabled: true }] };
      fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
      this.writeProps(id, { 'server-port': cfg.port, motd: cfg.name });
      this.save(cfg);
      return this.view(id);
    } catch (err) {
      fs.rmSync(dir, { recursive: true, force: true });
      this.live.delete(id);
      throw err;
    }
  }

  async start(id) {
    const e = this.entry(id);
    if (e.state !== 'stopped') return;
    this.setState(id, 'starting');
    try {
      const cfg = this.config(id);
      this.checkMemory(cfg.ram);
      if (!(await portFree(cfg.port))) throw new Error(`Port ${cfg.port} is already in use`);
      const java = await ensureJava(this.dataDir, cfg.java, { onLog: (l) => this.log(id, l) });
      const args = [`-Xms1G`, `-Xmx${cfg.ram}G`, ...(cfg.flags ? cfg.flags.split(/\s+/) : [])];
      if (cfg.argsFile) args.push(`@${cfg.argsFile}`, 'nogui');
      else args.push('-jar', cfg.jar, 'nogui');
      const proc = spawn(java, args, { cwd: this.dir(id), windowsHide: true });
      e.proc = proc;
      e.wanted = false;
      e.started = Date.now();
      this.save({ ...this.config(id), lastRun: Date.now() });
      for (const stream of [proc.stdout, proc.stderr]) {
        let rest = '';
        stream.setEncoding('utf8');
        stream.on('data', (chunk) => {
          const lines = (rest + chunk).split(/\r?\n/);
          rest = lines.pop();
          lines.forEach((l) => this.read(id, l));
        });
      }
      proc.stdin.on('error', () => {});
      const ended = (msg, failed) => {
        if (e.proc !== proc) return;
        e.proc = null;
        try { this.save({ ...this.config(id), lastRun: Date.now() }); } catch { /* folder removed */ }
        const crashed = failed && !e.wanted;
        // A server that never finished starting failed, even if it exited normally.
        if (!e.wanted && (failed || e.state === 'starting')) e.problem = diagnose(e.log);
        this.log(id, msg);
        this.setState(id, 'stopped');
        if (crashed) this.crashed(id);
      };
      proc.on('error', (err) => ended(err.message, false));
      proc.on('close', (code) => ended(`Server stopped (code ${code ?? 'killed'})`, code !== 0));
    } catch (err) {
      this.log(id, err.message);
      this.entry(id).problem = diagnose([err.message]);
      this.setState(id, 'stopped');
      throw err;
    }
  }
  crashed(id) {
    const e = this.entry(id);
    this.trigger(id, 'crash');
    if (!this.config(id).autoRestart) return;
    // Gives up after three crashes in ten minutes so a broken server does not loop.
    e.crashes = [...(e.crashes || []).filter((t) => Date.now() - t < 600000), Date.now()];
    if (e.crashes.length > 3) return this.log(id, 'Crashed too many times. Not restarting.');
    this.log(id, 'Restarting after a crash');
    this.start(id).catch(() => {});
  }
  read(id, line) {
    const e = this.entry(id);
    this.log(id, line);
    if (e.state === 'starting' && /\]: Done \([\d.,]+s\)!/.test(line)) this.setState(id, 'running');
    // Anchored to the log prefix so chat messages cannot fake a join or leave.
    const m = line.match(/^\[[^\]]*\](?: \[[^\]]*\])*: (\w{1,16}) (joined|left) the game$/);
    if (m) {
      m[2] === 'joined' ? e.players.add(m[1]) : e.players.delete(m[1]);
      history.record(this.dataDir, id, m[1]);
      this.setState(id, e.state);
      this.trigger(id, m[2] === 'joined' ? 'join' : 'leave', m[1]);
    }
  }
  command(id, text) {
    const e = this.entry(id);
    if (!e.proc) throw new Error('The server is not running');
    const clean = String(text).replace(/[\r\n]+/g, ' ').replace(/^\//, '');
    this.log(id, `> ${clean}`);
    e.proc.stdin.write(clean + '\n');
  }
  stop(id) {
    const e = this.entry(id);
    if (!e.proc || e.state === 'stopping') return;
    e.wanted = true;
    this.setState(id, 'stopping');
    e.proc.stdin.write('stop\n');
  }
  kill(id) { const e = this.entry(id); e.wanted = true; e.proc?.kill('SIGKILL'); }
  async portsClosed() { await Promise.all([...this.live.values()].map((e) => e.closing)); }
  running() { return [...this.live].filter(([, e]) => e.proc).map(([id]) => id); }
  async stopAll(timeout = 30000) {
    await Promise.all(this.running().map((id) => new Promise((resolve) => {
      const proc = this.entry(id).proc;
      const timer = setTimeout(() => proc.kill('SIGKILL'), timeout);
      proc.once('close', () => { clearTimeout(timer); resolve(); });
      this.stop(id);
    })));
  }
  mustBeStopped(id) { if (this.entry(id).state !== 'stopped') throw new Error('Stop the server first'); }
  remove(id) {
    this.mustBeStopped(id);
    const kept = this.backups(id).filter((b) => b.keep);
    if (kept.length) {
      const to = path.join(this.dataDir, 'kept', `${this.config(id).name.replace(/[^\w \-]/g, '').trim() || 'server'} ${id}`);
      fs.mkdirSync(to, { recursive: true });
      for (const b of kept) fs.renameSync(path.join(this.backupDir(id), b.name), path.join(to, b.name));
    }
    history.forget(this.dataDir, id);
    fs.rmSync(this.dir(id), { recursive: true, force: true });
    fs.rmSync(this.backupDir(id), { recursive: true, force: true });
    this.live.delete(id);
  }

  waitLine(id, re, ms) {
    return new Promise((resolve, reject) => {
      const on = (m) => { if (m.id === id && re.test(m.line)) done(resolve); };
      const done = (fn, v) => { clearTimeout(t); this.off('log', on); fn(v); };
      const t = setTimeout(() => done(reject, new Error('The server did not finish saving')), ms);
      this.on('log', on);
    });
  }
  // App-wide settings: where the second copy of each backup goes.
  appSettings() {
    try { return JSON.parse(fs.readFileSync(path.join(this.dataDir, 'app.json'), 'utf8')); } catch { return {}; }
  }
  saveAppSettings(changes) {
    fs.writeFileSync(path.join(this.dataDir, 'app.json'), JSON.stringify({ ...this.appSettings(), ...changes }, null, 2));
  }
  freeSpace(dir = this.dataDir) {
    try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return null; }
  }
  backupFile(id, name) {
    if (!/^[\w-]+(\.keep)?\.zip$/.test(name)) throw new Error('Unknown backup');
    return path.join(this.backupDir(id), name);
  }
  // Favourite backups are marked in the file name, so the mark survives anything.
  backups(id) {
    const d = this.backupDir(id);
    if (!fs.existsSync(d)) return [];
    return fs.readdirSync(d).filter((f) => f.endsWith('.zip'))
      .map((name) => {
        const st = fs.statSync(path.join(d, name));
        return { name, size: st.size, time: st.mtimeMs, keep: name.endsWith('.keep.zip') };
      })
      .sort((a, b) => b.time - a.time);
  }
  copyDir(id) {
    const root = this.appSettings().backupCopy;
    if (!root) return null;
    const label = this.config(id).name.replace(/[^\w \-]/g, '').trim() || 'server';
    return path.join(root, `${label} ${id}`);
  }
  // Copies over anything the second folder does not have yet. It never deletes there.
  async syncCopies(id) {
    const dir = this.copyDir(id);
    if (!dir) return;
    try {
      // A missing drive must not be recreated as an ordinary folder somewhere else.
      if (!fs.existsSync(this.appSettings().backupCopy)) throw new Error('The folder is not there');
      await fs.promises.mkdir(dir, { recursive: true });
      for (const b of this.backups(id)) {
        const to = path.join(dir, b.name);
        if (fs.existsSync(to)) continue;
        await fs.promises.copyFile(path.join(this.backupDir(id), b.name), `${to}.part`);
        await fs.promises.rename(`${to}.part`, to);
      }
    } catch (err) {
      this.log(id, `Second backup copy failed: ${err.message}`);
    }
  }
  // Removes the oldest ordinary backups over the limit. Favourites are not counted.
  prune(id) {
    const keep = this.config(id).keepBackups;
    if (keep) this.backups(id).filter((b) => !b.keep).slice(keep).forEach((b) => this.deleteBackup(id, b.name));
  }
  setKeepCount(id, count) {
    this.save({ ...this.config(id), keepBackups: clamp(count, 0, 500) });
  }
  favourite(id, name, on) {
    const from = this.backupFile(id, name);
    const next = `${name.replace(/(\.keep)?\.zip$/, '')}${on ? '.keep' : ''}.zip`;
    if (next === name) return next;
    fs.renameSync(from, this.backupFile(id, next));
    const dir = this.copyDir(id);
    if (dir && fs.existsSync(path.join(dir, name))) fs.renameSync(path.join(dir, name), path.join(dir, next));
    return next;
  }
  // True when nothing has run since the newest backup, so another would be identical.
  unchanged(id) {
    if (this.entry(id).state !== 'stopped' || !this.backups(id).length) return false;
    const { lastRun = 0, lastBackup = 0 } = this.config(id);
    return lastBackup >= lastRun;
  }
  async backup(id, internal = false) {
    const e = this.entry(id);
    if (!internal && e.state === 'updating') throw new Error('Wait for the update to finish');
    if (e.state === 'starting' || e.state === 'stopping') throw new Error('Wait for the server to finish starting or stopping');
    const live = e.state === 'running';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    let name = `${stamp}.zip`;
    const taken = (n) => [n, n.replace(/\.zip$/, '.keep.zip')].some((f) => fs.existsSync(path.join(this.backupDir(id), f)));
    for (let n = 2; taken(name); n++) name = `${stamp}-${n}.zip`;
    const free = this.freeSpace();
    if (free !== null && free < 1073741824) throw new Error('Less than 1 GB free. Backup not made.');
    try {
      if (live) {
        this.command(id, 'save-off');
        const saved = this.waitLine(id, /\]: Saved the game/, 60000);
        this.command(id, 'save-all flush');
        await saved;
      }
      // Downloaded libraries and logs are left out; they are not part of the world.
      await zipDir(this.dir(id), path.join(this.backupDir(id), name),
        (rel) => /^(libraries|versions|cache|logs|crash-reports)$/.test(rel) || rel.endsWith('session.lock'));
    } finally {
      if (live && e.proc) this.command(id, 'save-on');
    }
    this.save({ ...this.config(id), lastBackup: Date.now() });
    await this.syncCopies(id);
    this.prune(id);
    return name;
  }
  async restore(id, name) {
    this.mustBeStopped(id);
    const file = this.backupFile(id, name);
    const tmp = path.join(this.dataDir, `restore-${id}`);
    fs.rmSync(tmp, { recursive: true, force: true });
    try {
      await unzip(file, tmp);
      await this.backup(id, true); // safety copy of what is about to be replaced
      for (const item of fs.readdirSync(tmp)) {
        const target = path.join(this.dir(id), item);
        fs.rmSync(target, { recursive: true, force: true });
        fs.renameSync(path.join(tmp, item), target);
      }
      this.save({ ...this.config(id), lastRun: Date.now() + 1000 }); // files changed: back up next time
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  deleteBackup(id, name) {
    if (name.endsWith('.keep.zip')) throw new Error('Remove it from favourites first');
    fs.rmSync(this.backupFile(id, name), { force: true });
    const dir = this.copyDir(id);
    try { if (dir) fs.rmSync(path.join(dir, name), { force: true }); } catch { /* drive unplugged */ }
  }
}
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo)); }
module.exports = { Manager };
