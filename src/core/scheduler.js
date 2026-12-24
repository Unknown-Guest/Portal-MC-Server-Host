const crypto = require('crypto');
const TRIGGERS = ['interval', 'daily', 'started', 'stopped', 'crash', 'join', 'leave'];
const ACTIONS = ['command', 'backup', 'start', 'stop', 'restart'];

class Scheduler {
  constructor(manager, every = 10000) {
    this.m = manager;
    this.last = new Map();
    manager.on('trigger', (t) => this.fire(t));
    this.timer = setInterval(() => this.tick(new Date()), every);
    this.timer.unref?.();
  }
  list(id) { return this.m.config(id).schedules || []; }
  add(id, s) {
    if (!TRIGGERS.includes(s.on) || !ACTIONS.includes(s.action)) throw new Error('Choose a trigger and an action');
    if (s.on === 'interval' && !(Number(s.value) >= 1)) throw new Error('Enter the number of minutes');
    if (s.on === 'daily' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.value)) throw new Error('Enter a time');
    const command = String(s.command || '').trim();
    if (s.action === 'command' && !command) throw new Error('Enter a command');
    const cfg = this.m.config(id);
    const task = { id: crypto.randomBytes(4).toString('hex'), on: s.on, value: s.value || '', action: s.action, command, enabled: true };
    this.m.save({ ...cfg, schedules: [...(cfg.schedules || []), task] });
    this.last.set(task.id, Date.now());
  }
  change(id, taskId, fn) {
    const cfg = this.m.config(id);
    this.m.save({ ...cfg, schedules: fn(cfg.schedules || [], taskId) });
  }
  toggle(id, taskId) { this.change(id, taskId, (l) => l.map((t) => (t.id === taskId ? { ...t, enabled: !t.enabled } : t))); }
  remove(id, taskId) { this.change(id, taskId, (l) => l.filter((t) => t.id !== taskId)); }

  async run(id, task, player) {
    const running = this.m.entry(id).state === 'running';
    try {
      if (task.action === 'command' && running) this.m.command(id, task.command.replaceAll('{player}', player || ''));
      else if (task.action === 'backup') {
        if (!this.m.unchanged(id)) await this.m.backup(id);
      }
      else if (task.action === 'start') await this.m.start(id);
      else if (task.action === 'stop') this.m.stop(id);
      else if (task.action === 'restart' && running) await this.m.restart(id);
    } catch (err) {
      this.m.log(id, `Scheduled ${task.action} failed: ${err.message}`);
    }
  }
  fire({ id, type, player }) {
    return Promise.all(this.list(id).filter((t) => t.enabled && t.on === type).map((t) => this.run(id, t, player)));
  }
  tick(now) {
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const jobs = [];
    for (const s of this.m.list()) {
      for (const t of (s.schedules || []).filter((x) => x.enabled)) {
        if (t.on === 'interval') {
          if (!this.last.has(t.id)) this.last.set(t.id, now.getTime());
          else if (now.getTime() - this.last.get(t.id) >= t.value * 60000) { this.last.set(t.id, now.getTime()); jobs.push(this.run(s.id, t)); }
        } else if (t.on === 'daily' && t.value === hhmm && this.last.get(t.id) !== `${now.toDateString()} ${hhmm}`) {
          this.last.set(t.id, `${now.toDateString()} ${hhmm}`);
          jobs.push(this.run(s.id, t));
        }
      }
    }
    return Promise.all(jobs);
  }
  stop() { clearInterval(this.timer); }
}
module.exports = { Scheduler };
