const fs = require('fs');
const path = require('path');
const history = require('./history');
const COMMANDS = {
  op: 'op', deop: 'deop', kick: 'kick', ban: 'ban', pardon: 'pardon',
  allow: 'whitelist add', disallow: 'whitelist remove',
};
const names = (dir, file) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).map((p) => p.name).filter(Boolean); } catch { return []; }
};
function lists(m, id) {
  const dir = m.dir(id);
  const online = m.view(id).players;
  const offline = Object.entries(history.everyone(m.dataDir, id, dir))
    .filter(([name]) => !online.includes(name))
    .sort((a, b) => b[1] - a[1])
    .map(([name, seen]) => ({ name, seen }));
  return { online, offline, ops: names(dir, 'ops.json'), whitelist: names(dir, 'whitelist.json'), banned: names(dir, 'banned-players.json') };
}
function act(m, id, action, name) {
  if (!Object.hasOwn(COMMANDS, action)) throw new Error('Unknown action');
  if (!/^\w{1,16}$/.test(name)) throw new Error('Enter a valid player name');
  if (m.entry(id).state !== 'running') throw new Error('Start the server first');
  m.command(id, `${COMMANDS[action]} ${name}`);
}
module.exports = { lists, act };
