// Optional control panel for other devices on the network. Off until a password is set.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const UI = path.join(__dirname, '..', 'ui');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
// Actions that only make sense, or are only safe, at the host PC itself.
const LOCAL_ONLY = new Set(['openFolder', 'fileUpload', 'modsAdd', 'worldImport', 'appGet', 'appStartup', 'appPickCopy', 'appClearCopy', 'openKept', 'webGet', 'webSet']);
const hashOf = (password, salt) => crypto.scryptSync(password, salt, 32).toString('hex');

class Web {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'web.json');
    this.cfg = { enabled: false, port: 8080 };
    try { this.cfg = { ...this.cfg, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* first run */ }
    this.tokens = new Map();
    this.fails = new Map();
    this.events = [];
    this.seq = 0;
  }
  push(name, data) {
    this.events.push({ seq: ++this.seq, name, data });
    if (this.events.length > 500) this.events.shift();
  }
  get() { return { enabled: this.cfg.enabled, port: this.cfg.port, hasPassword: !!this.cfg.hash }; }
  async set(api, { enabled, port, password }) {
    const next = { ...this.cfg, enabled: !!enabled, port: Math.min(65535, Math.max(1024, Number(port) || 8080)) };
    if (password) {
      if (password.length < 8) throw new Error('Use at least 8 characters');
      next.salt = crypto.randomBytes(16).toString('hex');
      next.hash = hashOf(password, next.salt);
      this.tokens.clear();
    }
    if (next.enabled && !next.hash) throw new Error('Set a password first');
    this.cfg = next;
    fs.writeFileSync(this.file, JSON.stringify(next), { mode: 0o600 });
    await this.apply(api);
  }
  async apply(api) {
    await this.close();
    if (!this.cfg.enabled) return;
    const server = http.createServer((req, res) => this.handle(api, req, res).catch(() => res.destroy()));
    await new Promise((resolve, reject) => {
      server.once('error', () => reject(new Error(`Port ${this.cfg.port} is already in use`)));
      server.listen(this.cfg.port, resolve);
    });
    this.server = server;
  }
  async close() {
    if (!this.server) return;
    this.server.closeAllConnections();
    await new Promise((r) => this.server.close(r));
    this.server = null;
  }
  async handle(api, req, res) {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (!fs.readdirSync(UI).includes(name)) return send(404, { error: 'Not found' });
      return send(200, fs.readFileSync(path.join(UI, name)), TYPES[path.extname(name)]);
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2e6) return send(413, { error: 'Too large' });
    }
    const ip = req.socket.remoteAddress;
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const f = this.fails.get(ip) || { n: 0, until: 0 };
      if (Date.now() < f.until) return send(429, { error: 'Too many tries. Wait a minute.' });
      let password = '';
      try { password = String(JSON.parse(body).password || ''); } catch { /* treated as wrong */ }
      if (!crypto.timingSafeEqual(Buffer.from(hashOf(password, this.cfg.salt)), Buffer.from(this.cfg.hash))) {
        f.n++;
        if (f.n >= 5) { f.n = 0; f.until = Date.now() + 60000; }
        this.fails.set(ip, f);
        return send(401, { error: 'Wrong password' });
      }
      this.fails.delete(ip);
      const token = crypto.randomBytes(32).toString('hex');
      this.tokens.set(token, Date.now() + 12 * 3600000);
      return send(200, { token });
    }
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!(this.tokens.get(token) > Date.now())) return send(401, { error: 'Sign in again' });
    if (url.pathname === '/api/events') {
      const since = Number(url.searchParams.get('since'));
      return send(200, { seq: this.seq, events: since < 0 ? [] : this.events.filter((e) => e.seq > since) });
    }
    if (req.method === 'POST' && url.pathname === '/api/call') {
      try {
        const { name, args = [] } = JSON.parse(body);
        if (!Object.hasOwn(api, name) || LOCAL_ONLY.has(name)) throw new Error('Not available here');
        return send(200, { value: await api[name](...args) });
      } catch (err) {
        return send(200, { error: err.message });
      }
    }
    return send(404, { error: 'Not found' });
  }
}
module.exports = { Web };
