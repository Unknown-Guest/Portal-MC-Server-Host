const os = require('os');
const pidusage = require('pidusage');

// Samples every running server and keeps the last few minutes for the graphs.
class Stats {
  constructor(manager, every = 2000) {
    this.m = manager;
    this.history = new Map();
    this.timer = setInterval(() => this.sample().catch(() => {}), every);
    this.timer.unref?.();
  }
  async sample() {
    for (const id of this.m.running()) {
      const e = this.m.entry(id);
      try {
        const u = await pidusage(e.proc.pid);
        const list = this.history.get(id) || [];
        list.push({ t: Date.now(), cpu: Math.min(100, u.cpu / os.cpus().length), mem: u.memory, players: e.players.size });
        this.history.set(id, list.slice(-150));
      } catch { /* the process ended between checks */ }
    }
  }
  get(id) { return this.m.entry(id).proc ? this.history.get(id) || [] : []; }
  stop() { clearInterval(this.timer); }
}
module.exports = { Stats };
