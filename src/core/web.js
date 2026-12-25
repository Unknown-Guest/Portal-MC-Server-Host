// Optional control panel for other devices, always over https. Off until a password is set.
// Devices on the home network can use it once it is on; the rest of the internet only if that is allowed too.
const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { promisify } = require('util');
const upnp = require('./upnp');
const { certificate } = require('./certificate');

const scrypt = promisify(crypto.scrypt);
const UI = path.join(__dirname, '..', 'ui');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
// Actions that only make sense, or are only safe, at the host PC itself.
const LOCAL_ONLY = new Set(['openFolder', 'fileUpload', 'modsAdd', 'worldImport', 'appGet', 'appStartup', 'appPickCopy', 'appClearCopy', 'openKept', 'webGet', 'webSet', 'webSignOut', 'updateGet', 'updateCheck', 'updateInstall']);
// From outside the home network these also need "file and mod changes" to be allowed.
const CHANGES = new Set(['fileWrite', 'fileRename', 'fileMkdir', 'fileDelete', 'modsInstall', 'modsToggle', 'modsRemove']);
const SESSION = 12 * 3600000;
const STRONG = 12;
const hashOf = async (password, salt) => (await scrypt(password, salt, 32)).toString('hex');
const cleanIp = (ip = '') => ip.replace(/^::ffff:/, '');
const isHome = (ip) => ip === '::1' || /^(fe80|f[cd][0-9a-f]{2}):/i.test(ip) || (net.isIPv4(ip) && upnp.isPrivate(ip));

class Web {
  constructor(dataDir, { lanAddress = () => '127.0.0.1' } = {}) {
    this.dataDir = dataDir;
    this.lanAddress = lanAddress;
    this.file = path.join(dataDir, 'web.json');
    this.logFile = path.join(dataDir, 'signins.json');
    this.cfg = { enabled: false, port: 8080, internet: false, changes: false };
    try { this.cfg = { ...this.cfg, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* first run */ }
    try { this.signins = JSON.parse(fs.readFileSync(this.logFile, 'utf8')); } catch { this.signins = []; }
    this.isHome = isHome;
    this.tokens = new Map();
    this.fails = new Map();
    this.outsideFails = [];
    this.events = [];
    this.seq = 0;
    this.sockets = new Set();
    this.fingerprint = '';
    this.mapping = null;
    this.publicAddress = '';
    this.routerError = '';
  }
  push(name, data) {
    this.events.push({ seq: ++this.seq, name, data });
    if (this.events.length > 500) this.events.shift();
  }
  get() {
    const { enabled, port, hash, internet, changes } = this.cfg;
    return { enabled, port, hasPassword: !!hash, internet, changes, publicAddress: this.publicAddress, routerError: this.routerError, fingerprint: this.fingerprint, signins: this.signins };
  }
  // Whether the app has to stay running for someone who is away.
  reachableFromOutside() { return !!(this.server && this.cfg.internet); }
  signOut() { this.tokens.clear(); }
  async set(api, { enabled, port, password, internet = false, changes = false }) {
    const next = { ...this.cfg, enabled: !!enabled, internet: !!internet, changes: !!changes, port: Math.min(65535, Math.max(1024, Number(port) || 8080)) };
    if (password) {
      if (password.length < 8) throw new Error('Use at least 8 characters');
      next.salt = crypto.randomBytes(16).toString('hex');
      next.hash = await hashOf(password, next.salt);
      next.strong = password.length >= STRONG;
    }
    if (next.enabled && !next.hash) throw new Error('Set a password first');
    if (next.enabled && next.internet && !next.strong) throw new Error(`Set a password of at least ${STRONG} characters for access from outside your network`);
    if (password) this.signOut();
    this.cfg = next;
    fs.writeFileSync(this.file, JSON.stringify(next), { mode: 0o600 });
    await this.apply(api);
  }
  async apply(api) {
    await this.close();
    if (!this.cfg.enabled) return;
    const tls = await certificate(this.dataDir, this.lanAddress());
    this.fingerprint = tls.fingerprint;
    const answer = (req, res) => this.handle(api, req, res).catch(() => res.destroy());
    const secure = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, answer);
    // Someone who types the address without https is sent to it.
    const plain = http.createServer((req, res) => {
      const host = /^[\w.\-:[\]]+$/.test(req.headers.host || '') ? req.headers.host : null;
      if (!host) return res.writeHead(400).end();
      res.writeHead(301, { Location: `https://${host}${req.url.startsWith('/') ? req.url : '/'}` }).end();
    });
    // One port for both: the first byte says whether the browser is speaking https.
    const server = net.createServer((socket) => {
      if (!this.cfg.internet && !this.isHome(cleanIp(socket.remoteAddress))) return socket.destroy();
      if (this.sockets.size >= 200) return socket.destroy();
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('error', () => socket.destroy());
      const idle = setTimeout(() => socket.destroy(), 10000);
      socket.once('data', (first) => {
        clearTimeout(idle);
        socket.pause();
        socket.unshift(first);
        (first[0] === 22 ? secure : plain).emit('connection', socket);
        process.nextTick(() => socket.resume());
      });
    });
    await new Promise((resolve, reject) => {
      server.once('error', () => reject(new Error(`Port ${this.cfg.port} is already in use`)));
      server.listen(this.cfg.port, resolve);
    });
    this.server = server;
    if (this.cfg.internet) await this.openRouter();
  }
  async openRouter() {
    try {
      this.mapping = await upnp.open(this.cfg.port, this.lanAddress());
      this.publicAddress = this.mapping.address;
    } catch (err) {
      this.routerError = err.message;
    }
  }
  async close() {
    const { server, mapping } = this;
    this.server = this.mapping = null;
    this.publicAddress = this.routerError = '';
    if (server) {
      for (const s of this.sockets) s.destroy();
      await new Promise((r) => server.close(r));
    }
    if (mapping) await mapping.close().catch(() => {});
  }
  note(ip, ok) {
    this.signins.unshift({ time: Date.now(), ip, ok });
    this.signins.length = Math.min(this.signins.length, 20);
    try { fs.writeFileSync(this.logFile, JSON.stringify(this.signins)); } catch { /* not important */ }
  }
  // Five wrong passwords lock that address out, for longer each time. Many from outside pause all outside sign-ins.
  async login(ip, body) {
    const now = Date.now(), home = this.isHome(ip);
    this.outsideFails = this.outsideFails.filter((t) => now - t < 900000);
    const f = this.fails.get(ip) || { n: 0, locks: 0, until: 0 };
    if (now < f.until || (!home && this.outsideFails.length >= 30)) return [429, { error: 'Too many tries. Wait a while.' }];
    // Counted before the password is checked, so many tries at once cannot get past the limit.
    f.n++;
    if (f.n >= 5) { f.until = now + Math.min(3600000, 60000 * 2 ** f.locks); f.locks++; f.n = 0; }
    if (this.fails.size > 1000) this.fails.clear();
    this.fails.set(ip, f);
    if (!home) this.outsideFails.push(now);
    let password = '';
    try { password = String(JSON.parse(body).password || '').slice(0, 200); } catch { /* treated as wrong */ }
    if (!crypto.timingSafeEqual(Buffer.from(await hashOf(password, this.cfg.salt)), Buffer.from(this.cfg.hash))) {
      this.note(ip, false);
      return [401, { error: 'Wrong password' }];
    }
    this.fails.delete(ip);
    if (!home) this.outsideFails.pop();
    this.note(ip, true);
    for (const [t, until] of this.tokens) if (until < now) this.tokens.delete(t);
    const token = crypto.randomBytes(32).toString('hex');
    this.tokens.set(token, now + SESSION);
    return [200, { token }];
  }
  async handle(api, req, res) {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "frame-ancestors 'none'", 'Cache-Control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const ip = cleanIp(req.socket.remoteAddress);
    const home = this.isHome(ip);
    if (!home && !this.cfg.internet) return send(403, { error: 'Not available here' });
    const url = new URL(req.url, 'https://x');
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (!fs.readdirSync(UI).includes(name)) return send(404, { error: 'Not found' });
      return send(200, fs.readFileSync(path.join(UI, name)), TYPES[path.extname(name)]);
    }
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const signedIn = this.tokens.get(token) > Date.now();
    // Nobody who has not signed in gets to send more than a password.
    const limit = signedIn ? 2e6 : 2000;
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > limit) return send(413, { error: 'Too large' });
    }
    if (req.method === 'POST' && url.pathname === '/api/login') return send(...await this.login(ip, body));
    if (!signedIn) return send(401, { error: 'Sign in again' });
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      this.tokens.delete(token);
      return send(200, {});
    }
    if (url.pathname === '/api/events') {
      const since = Number(url.searchParams.get('since'));
      return send(200, { seq: this.seq, events: since < 0 ? [] : this.events.filter((e) => e.seq > since) });
    }
    if (req.method === 'POST' && url.pathname === '/api/call') {
      try {
        const { name, args = [] } = JSON.parse(body);
        if (!Object.hasOwn(api, name) || LOCAL_ONLY.has(name)) throw new Error('Not available here');
        if (!home && !this.cfg.changes && CHANGES.has(name)) throw new Error('File and mod changes are turned off outside your network');
        // Java flags can run programs on the PC, so they are only ever set there.
        if (name === 'saveSettings') args[1] = { ...args[1], flags: api.settings(args[0]).flags };
        return send(200, { value: await api[name](...args) });
      } catch (err) {
        return send(200, { error: err.message });
      }
    }
    return send(404, { error: 'Not found' });
  }
}
module.exports = { Web };
