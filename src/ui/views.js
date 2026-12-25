const uptime = (from) => {
  if (!from) return '-';
  const m = Math.floor((Date.now() - from) / 60000);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
const tile = (label, value, part) => el('div', { className: 'tile' }, el('div', { className: 'tile-n' }, value), el('div', { className: 'tile-t' }, label),
  part === undefined ? null : el('div', { className: 'meter' }, el('i', { style: `width:${Math.min(100, Math.max(0, part * 100))}%` })));
const card = (title, ...kids) => el('section', { className: 'card' }, el('div', { className: 'label' }, title), ...kids);

function chart(values, max) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 80');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'chart');
  for (const y of [4, 28.7, 53.3, 78]) {
    const grid = document.createElementNS(NS, 'path');
    grid.setAttribute('d', `M0 ${y}H300`);
    svg.append(grid);
  }
  const points = values.map((v, i) => `${i * (300 / Math.max(1, values.length - 1))},${78 - (Math.min(v, max) / (max || 1)) * 74}`);
  if (points.length > 1) {
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', points.join(' '));
    const area = document.createElementNS(NS, 'polygon');
    area.setAttribute('points', `0,80 ${points.join(' ')} 300,80`);
    svg.append(area, line);
  }
  return svg;
}

async function overviewTab(body) {
  const list = await call('overview');
  const low = diskWarning(await call('disk'));
  if (low) body.append(low);
  const signOut = () => (window.host.remote ? btn('Sign out', () => window.host.signOut()) : null);
  if (!list.length) {
    body.append(empty('server', 'No servers yet'), el('div', { className: 'row center' }, btn('New server', newServer, { className: 'primary' }), signOut()));
    return;
  }
  const grid = el('div', { className: 'grid' }, list.map((s) => el('section', { className: 'card' },
    btn(s.name, () => open(s.id), { className: 'name' }),
    el('div', { className: 'dim' }, el('span', { className: `dot ${s.state}` }), `${s.state} \u00b7 ${s.type} ${s.version}`),
    el('div', { className: 'tiles' },
      tile('CPU', s.now ? `${s.now.cpu.toFixed(0)}%` : '-', s.now ? s.now.cpu / 100 : 0), tile('MEMORY', s.now ? size(s.now.mem) : '-', s.now ? s.now.mem / (s.ram * 1073741824) : 0), tile('PLAYERS', String(s.players.length))),
    el('div', { className: 'row' },
      btn('Start', () => call('start', s.id), { disabled: s.state !== 'stopped' }),
      btn('Stop', () => call('stop', s.id), { disabled: !['running', 'starting'].includes(s.state) }),
      btn('Console', () => open(s.id, 'Console'))))));
  body.append(el('div', { className: 'row' }, btn('New server', newServer, { className: 'primary' }),
    el('span', { className: 'grow' }), signOut()), grid);
}

async function remoteTab(body) {
  const w = await call('webGet');
  const check = (id, checked) => el('input', { type: 'checkbox', checked, id });
  const on = check('w-on', w.enabled), outside = check('w-out', w.internet), changes = check('w-changes', w.changes);
  const port = el('input', { type: 'number', value: w.port, id: 'w-port' });
  const password = el('input', { type: 'password', id: 'w-pass', autocomplete: 'new-password', placeholder: w.hasPassword ? 'Unchanged' : '' });
  const value = (label, text) => [el('label', {}, label), el('span', { className: 'selectable path' }, text)];
  body.append(el('form', {},
    el('label', { htmlFor: 'w-on' }, 'Remote access'), toggle(on),
    el('label', { htmlFor: 'w-port' }, 'Port'), port,
    el('label', { htmlFor: 'w-pass' }, 'Password'), password,
    el('label', { htmlFor: 'w-out' }, 'Outside your network'), toggle(outside),
    el('label', { htmlFor: 'w-changes' }, 'File and mod changes from outside'), toggle(changes),
    w.enabled ? value('Home address', `https://${w.address}:${w.port}`) : [],
    w.publicAddress ? value('Internet address', `https://${w.publicAddress}`) : [],
    w.routerError ? [el('label', {}, 'Router'), el('span', { className: 'error' }, `${w.routerError}. TCP ${w.port}`)] : [],
    w.enabled ? value('Certificate', w.fingerprint) : [],
    el('div', { className: 'full row' },
      btn('Save', async () => {
        await call('webSet', { enabled: on.checked, port: port.value, password: password.value, internet: outside.checked, changes: changes.checked });
        await render();
      }, { className: 'primary' }),
      w.enabled ? btn('Sign out everyone', async () => { await call('webSignOut'); toast('Signed out', true); }) : null)));
  if (w.signins.length) {
    body.append(el('div', { className: 'label' }, 'Sign-ins'), ...w.signins.map((s) => el('div', { className: 'item' },
      el('span', { className: 'grow' }, new Date(s.time).toLocaleString('en-AU')),
      el('span', { className: 'dim' }, s.ip),
      el('span', { className: s.ok ? 'dim' : 'error' }, s.ok ? 'Signed in' : 'Failed'))));
  }
}

async function statusTab(body, s) {
  const history = await call('stats', s.id);
  const now = history.at(-1);
  const top = Math.max(1, ...history.map((h) => h.players));
  const copy = (label, value) => el('div', { className: 'item' }, el('span', { className: 'dim' }, label), el('span', { className: 'grow selectable' }, value),
    navigator.clipboard ? btn('Copy', () => navigator.clipboard.writeText(value)) : null);
  if (s.problem) {
    body.append(card('PROBLEM', el('div', { className: 'error' }, s.problem.title), el('div', { className: 'dim selectable' }, s.problem.detail),
      el('div', { className: 'row' }, s.problem.fix ? btn(s.problem.label, async () => { await call('fix', s.id); await refresh(); }, { className: 'primary', disabled: s.state !== 'stopped' }) : null,
        btn('Console', () => open(s.id, 'Console')))));
  }
  body.append(card('ADDRESS', copy('SAME NETWORK', s.address),
    s.internet?.address ? copy('INTERNET', s.internet.address) : s.internet ? el('div', { className: 'dim' }, s.internet.text) : null));
  body.append(
    el('div', { className: 'tiles' },
      tile('CPU', now ? `${now.cpu.toFixed(0)}%` : '-', now ? now.cpu / 100 : 0), tile('MEMORY', now ? size(now.mem) : '-', now ? now.mem / (s.ram * 1073741824) : 0),
      tile('PLAYERS', String(s.players.length)), tile('UPTIME', uptime(s.started))),
    el('div', { className: 'grid' },
      card('CPU', chart(history.map((h) => h.cpu), 100)),
      card(`MEMORY / ${s.ram} GB`, chart(history.map((h) => h.mem), s.ram * 1073741824)),
      card('PLAYERS', chart(history.map((h) => h.players), top)),
      Object.assign(card('ONLINE', s.players.length ? s.players.map((p) => el('div', { className: 'item' }, p)) : empty('Players', 'Nobody')), { className: 'card wide' })));
}

const lineClass = (l) => (/\/(ERROR|FATAL)\]|Exception/.test(l) ? 'err' : /\/WARN\]/.test(l) ? 'warn' : /^> /.test(l) ? 'cmd' : '');
const sent = [];
let filter = '';
function consoleLine(text) {
  const node = el('div', { className: lineClass(text) }, text);
  node.hidden = !!filter && !text.toLowerCase().includes(filter);
  return node;
}
async function consoleTab(body, s) {
  const out = el('div');
  const find = el('input', { value: filter, placeholder: 'Filter', ariaLabel: 'Filter', oninput: () => {
    filter = find.value.toLowerCase();
    for (const n of out.children) n.hidden = !!filter && !n.textContent.toLowerCase().includes(filter);
  } });
  const input = el('input', { className: 'grow', placeholder: 'Command', ariaLabel: 'Command' });
  let back = 0;
  input.onkeydown = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    back = Math.max(0, Math.min(sent.length, back + (e.key === 'ArrowUp' ? 1 : -1)));
    input.value = back ? sent[sent.length - back] : '';
  };
  const send = el('form', { className: 'row', onsubmit: safely(async () => {
    if (!input.value.trim()) return;
    await call('command', s.id, input.value);
    sent.push(input.value);
    back = 0;
    input.value = '';
  }) }, input, el('button', {}, 'Send'));
  body.append(find, out, send);
  const past = await call('history', s.id);
  out.append(...past.lines.map(consoleLine));
  // Live lines are only accepted once history is in, and only if newer than it.
  out.dataset.last = past.n;
  out.id = 'console';
  out.scrollTop = out.scrollHeight;
}

async function playersTab(body, s) {
  const lists = await call('players', s.id);
  const running = s.state === 'running';
  const act = (action, name) => async () => {
    await call('playerAction', s.id, action, name);
    setTimeout(() => tab === 'Players' && render(), 800);
  };
  const button = (label, action, name, cls = '') => btn(label, act(action, name), { disabled: !running, className: cls });
  const name = el('input', { className: 'grow', placeholder: 'Player name', ariaLabel: 'Player name' });
  const add = (label, action) => btn(label, () => act(action, name.value.trim())(), { disabled: !running });
  const group = (title, names, actions) => card(title, names.length
    ? names.map((n) => el('div', { className: 'item' }, el('span', { className: 'grow' }, n), actions(n)))
    : el('div', { className: 'dim' }, 'None'));
  body.append(
    el('div', { className: 'row' }, name, add('Whitelist', 'allow'), add('Make op', 'op'), add('Ban', 'ban')),
    group('ONLINE', lists.online, (n) => [button('Op', 'op', n), button('Kick', 'kick', n), button('Ban', 'ban', n, 'danger')]),
    card(`OFFLINE (${lists.offline.length})`, ...(lists.offline.length
      ? lists.offline.map((p) => el('div', { className: 'item' }, el('span', { className: 'grow' }, p.name),
        el('span', { className: 'dim' }, new Date(p.seen).toLocaleDateString('en-AU')),
        button('Op', 'op', p.name), button('Ban', 'ban', p.name, 'danger')))
      : [el('div', { className: 'dim' }, 'None')])),
    group('OPERATORS', lists.ops, (n) => button('Remove', 'deop', n)),
    group('WHITELIST', lists.whitelist, (n) => button('Remove', 'disallow', n)),
    group('BANNED', lists.banned, (n) => button('Unban', 'pardon', n)));
}

async function modsTab(body, s) {
  const stopped = s.state === 'stopped';
  const results = el('div', { className: 'body' });
  const installed = await call('modsList', s.id);
  const q = el('input', { className: 'grow', placeholder: 'Search Modrinth', ariaLabel: 'Search Modrinth' });
  async function run() {
    results.replaceChildren(el('div', { className: 'skeleton' }), el('div', { className: 'skeleton' }), el('div', { className: 'skeleton' }));
    const hits = await call('modsSearch', s.id, q.value);
    results.replaceChildren(...(hits.length ? hits.map((h) => el('div', { className: 'item' },
      h.icon ? el('img', { src: h.icon, alt: '' }) : null,
      el('div', { className: 'grow' }, el('b', {}, h.title), el('div', { className: 'dim' }, h.summary)),
      btn('Install', async (e) => {
        const b = e.target.closest('button');
        b.disabled = true; b.classList.add('busy');
        try { await call('modsInstall', s.id, h.id); await render(); } finally { b.disabled = false; b.classList.remove('busy'); }
      }, { disabled: !stopped }))) : [el('div', { className: 'dim' }, 'No results')]));
  }
  q.onkeydown = (e) => { if (e.key === 'Enter') safely(run)(); };
  body.append(
    el('div', { className: 'row' }, q, btn('Search', run), window.host.remote ? null : btn('Add .jar', async () => { await call('modsAdd', s.id); await render(); }, { disabled: !stopped })),
    ...(installed.length ? [el('div', { className: 'label' }, 'Installed')] : []),
    ...installed.map((m) => el('div', { className: 'item' },
      el('span', { className: `grow${m.enabled ? '' : ' off'}` }, m.name),
      btn(m.enabled ? 'Disable' : 'Enable', async () => { await call('modsToggle', s.id, m.file); await render(); }, { disabled: !stopped }),
      btn('Remove', () => confirmBox(`Remove ${m.name}?`, 'Remove', async () => { await call('modsRemove', s.id, m.file); await render(); }), { className: 'danger', disabled: !stopped }))),
    results);
}

async function filesTab(body, s) {
  const entries = await call('filesList', s.id, cwd);
  body.append(el('div', { className: 'row' },
    btn('Up', () => { cwd = cwd.split('/').slice(0, -1).join('/'); return render(); }, { disabled: !cwd }),
    el('span', { className: 'grow dim' }, `/${cwd}`),
    btn('New folder', () => askText('New folder', '', 'Create', (n) => call('fileMkdir', s.id, join(cwd, n)))),
    window.host.remote ? null : btn('Upload', async () => { await call('fileUpload', s.id, cwd); await render(); }),
    window.host.remote ? null : btn('Open folder', () => call('openFolder', s.id))),
  ...(entries.length ? [] : [empty('Files', 'Empty folder')]),
  ...entries.map((f) => el('div', { className: 'item' },
    icon(f.dir ? 'folder' : 'file'),
    btn(f.dir ? `${f.name}/` : f.name, () => (f.dir ? (cwd = join(cwd, f.name), render()) : edit(s, join(cwd, f.name))), { className: 'link grow' }),
    el('span', { className: 'dim' }, f.dir ? '' : size(f.size)),
    btn('Rename', () => askText('Rename', f.name, 'Rename', (n) => call('fileRename', s.id, join(cwd, f.name), n))),
    btn('Delete', () => confirmBox(`Delete ${f.name}?`, 'Delete', async () => { await call('fileDelete', s.id, join(cwd, f.name)); await render(); }), { className: 'danger' }))));
}
async function edit(s, rel) {
  const text = await call('fileRead', s.id, rel);
  const area = el('textarea', { value: text, spellcheck: false, ariaLabel: rel });
  document.querySelector('.body').replaceChildren(el('div', { className: 'row' }, el('span', { className: 'grow' }, rel),
    btn('Close', render), btn('Save', async () => { await call('fileWrite', s.id, rel, area.value); await render(); }, { className: 'primary' })), area);
}

const LOW = 5 * 1073741824;
const diskWarning = (free) => (free !== null && free < LOW ? card('LOW DISK SPACE', el('div', { className: 'error' }, `${size(free)} free`)) : null);

async function backupsTab(body, s) {
  const { list, keep, free } = await call('backupInfo', s.id);
  const count = el('input', { type: 'number', min: 0, max: 500, value: keep, id: 'b-keep', className: 'small' });
  count.onchange = safely(async () => { await call('backupKeep', s.id, count.value); toast('Saved', true); await render(); });
  const rows = (items) => items.map((b) => el('div', { className: 'item' },
    el('span', { className: 'grow' }, new Date(b.time).toLocaleString('en-AU')),
    el('span', { className: 'dim' }, size(b.size)),
    btn(b.keep ? 'Unfavourite' : 'Favourite', async () => { await call('favourite', s.id, b.name, !b.keep); await render(); }, { className: b.keep ? 'starred' : '' }),
    btn('Restore', () => confirmBox('Restore this backup?', 'Restore', async () => { await call('restore', s.id, b.name); await render(); }), { disabled: s.state !== 'stopped' }),
    b.keep ? null : btn('Delete', () => confirmBox('Delete this backup?', 'Delete', async () => { await call('deleteBackup', s.id, b.name); await render(); }), { className: 'danger' })));
  const favourites = list.filter((b) => b.keep), others = list.filter((b) => !b.keep);
  body.append(...[diskWarning(free)].filter(Boolean),
    el('div', { className: 'row' }, btn('Back up now', async (e) => {
      const b = e.target.closest('button');
      b.disabled = true; b.classList.add('busy');
      try { await call('backup', s.id); } finally { await render(); }
    }, { className: 'primary' }),
    el('span', { className: 'grow' }),
    el('label', { htmlFor: 'b-keep' }, 'Keep (0 = all)'), count),
    ...(favourites.length ? [el('div', { className: 'label' }, `Favourites (${favourites.length})`), ...rows(favourites)] : []),
    el('div', { className: 'label' }, keep ? `Backups (${others.length} / ${keep})` : `Backups (${others.length})`),
    ...(others.length ? rows(others) : [empty('Backups', 'No backups yet')]));
}

async function appTab(body) {
  const v = await call('appGet');
  const u = await call('updateGet');
  const startup = el('input', { type: 'checkbox', id: 'a-startup', checked: v.startWithWindows });
  startup.onchange = safely(async () => { await call('appStartup', startup.checked); toast('Saved', true); });
  body.append(el('form', {},
    el('label', {}, 'Version'), el('span', { className: 'selectable' }, u.version),
    u.status ? [el('label', {}, 'Update'), el('span', {}, u.status)] : [],
    el('label', { htmlFor: 'a-startup' }, 'Start with Windows'), toggle(startup),
    el('label', {}, 'Second backup folder'), el('span', { className: 'selectable path' }, v.backupCopy || 'Off'),
    el('div', { className: 'full row' },
      btn('Choose folder', async () => { await call('appPickCopy'); await render(); }),
      v.backupCopy ? btn('Turn off', async () => { await call('appClearCopy'); await render(); }) : null,
      btn('Open kept backups', () => call('openKept'))),
    el('div', { className: 'full row' },
      u.ready ? btn('Restart and update', () => confirmBox('Stop servers and update?', 'Restart and update', () => call('updateInstall')), { className: 'primary' })
        : btn('Check for updates', async () => { await call('updateCheck'); await render(); }))));
}

const WHEN = [['interval', 'Every (minutes)'], ['daily', 'Daily at'], ['started', 'Server started'], ['stopped', 'Server stopped'], ['crash', 'Server crashed'], ['join', 'Player joined'], ['leave', 'Player left']];
const DO = [['command', 'Run command'], ['backup', 'Back up'], ['restart', 'Restart'], ['start', 'Start'], ['stop', 'Stop']];
async function scheduleTab(body, s) {
  const tasks = await call('schedules', s.id);
  const when = select(WHEN, 'daily', { ariaLabel: 'When' });
  const value = el('input', { type: 'time', value: '04:00', ariaLabel: 'Value' });
  const action = select(DO, 'backup', { ariaLabel: 'Action' });
  const command = el('input', { className: 'grow', placeholder: 'say Welcome {player}', ariaLabel: 'Scheduled command', hidden: true });
  when.onchange = () => {
    value.hidden = !['interval', 'daily'].includes(when.value);
    value.type = when.value === 'daily' ? 'time' : 'number';
    value.value = when.value === 'daily' ? '04:00' : '30';
  };
  action.onchange = () => (command.hidden = action.value !== 'command');
  const label = (list, key) => list.find((x) => x[0] === key)[1];
  body.append(el('div', { className: 'row' }, when, value, action, command, btn('Add task', async () => {
    await call('scheduleAdd', s.id, { on: when.value, value: value.value, action: action.value, command: command.value });
    await render();
  }, { className: 'primary' })),
  ...(tasks.length ? [] : [empty('Schedule', 'No tasks yet')]),
  ...tasks.map((t) => {
    const on = el('input', { type: 'checkbox', checked: t.enabled, ariaLabel: 'Enabled', onchange: safely(async () => { await call('scheduleToggle', s.id, t.id); await render(); }) });
    const text = `${label(WHEN, t.on).replace(' (minutes)', t.on === 'interval' ? ` ${t.value} minutes` : '')}${t.on === 'daily' ? ` ${t.value}` : ''} \u2192 ${label(DO, t.action)}${t.command && t.action === 'command' ? `: ${t.command}` : ''}`;
    return el('div', { className: 'item' }, toggle(on), el('span', { className: `grow${t.enabled ? '' : ' off'}` }, text),
      btn('Delete', async () => { await call('scheduleRemove', s.id, t.id); await render(); }, { className: 'danger' }));
  }));
}

async function configurationTab(body, s) {
  const { groups, values } = await call('propsGet', s.id);
  const stopped = s.state === 'stopped', changed = {};
  const save = btn('Save', async () => { await call('propsSave', s.id, changed); toast('Saved', true); await refresh(); }, { className: 'primary', disabled: true });
  const find = el('input', { className: 'grow', placeholder: 'Search settings', ariaLabel: 'Search settings' });
  const cards = groups.map(([title, rows]) => card(title, rows.map(([key, name, type, fallback]) => {
    const value = values[key] ?? fallback;
    let input;
    if (type === 'bool') input = el('input', { type: 'checkbox', checked: value === 'true' });
    else if (Array.isArray(type)) input = select(type.includes(value) ? type : [value, ...type], value);
    else input = el('input', { type, value });
    Object.assign(input, { id: `p-${key}`, disabled: !stopped });
    input.onchange = () => { changed[key] = type === 'bool' ? String(input.checked) : input.value; save.disabled = false; };
    return el('div', { className: 'prop' }, el('label', { htmlFor: input.id }, name), type === 'bool' ? toggle(input) : input);
  })));
  find.oninput = () => {
    const q = find.value.toLowerCase();
    for (const c of cards) {
      const rows = [...c.querySelectorAll('.prop')];
      rows.forEach((r) => (r.hidden = !r.textContent.toLowerCase().includes(q)));
      c.hidden = rows.every((r) => r.hidden);
    }
  };
  body.append(el('div', { className: 'row' }, find, save), el('div', { className: 'grid' }, cards));
}

async function settingsTab(body, s) {
  const v = await call('settings', s.id), stopped = s.state === 'stopped';
  const input = (id, type, value) => el('input', type === 'checkbox' ? { id, type, checked: value, disabled: !stopped } : { id, type, value, disabled: !stopped });
  const f = {
    name: input('s-name', 'text', v.name), ram: input('s-ram', 'number', v.ram), port: input('s-port', 'number', v.port),
    keepBackups: input('s-keep', 'number', v.keepBackups), flags: input('s-flags', 'text', v.flags),
    openInternet: input('s-internet', 'checkbox', v.openInternet),
    autoStart: input('s-autostart', 'checkbox', v.autoStart), autoRestart: input('s-autorestart', 'checkbox', v.autoRestart),
  };
  const row = (label, node) => [el('label', { htmlFor: node.id }, label), node.type === 'checkbox' ? toggle(node) : node];
  body.append(el('form', {},
    row('Name', f.name), row('Memory (GB)', f.ram), row('Port', f.port), row('Backups to keep', f.keepBackups), row('Java flags', f.flags),
    row('Open to internet', f.openInternet), row('Start with app', f.autoStart), row('Restart on crash', f.autoRestart),
    el('div', { className: 'row full' },
      btn('Save', async () => {
        await call('saveSettings', s.id, Object.fromEntries(Object.entries(f).map(([k, n]) => [k, n.type === 'checkbox' ? n.checked : n.value])));
        await refresh();
      }, { className: 'primary', disabled: !stopped }),
      btn('Change version', () => versionBox(s), { disabled: !stopped }),
      btn('Duplicate', async () => { const copy = await call('duplicate', s.id); current = copy.id; await refresh(); }, { disabled: !stopped }),
      el('span', { className: 'grow' }),
      btn('Delete server', () => confirmBox(`Delete ${s.name}, its world and backups?`, 'Delete', async () => { await call('remove', s.id); await refresh(); }), { className: 'danger', disabled: !stopped }))));
}

async function versionBox(s) {
  const list = await call('versions', s.type);
  const version = select(list, s.version, { ariaLabel: 'Version' });
  modal(el('h2', {}, 'Change version'), version, el('div', { className: 'dim', id: 'progress' }), buttons(btn('Change', async (e) => {
    const b = e.target.closest('button');
    b.disabled = true;
    try { await call('changeVersion', s.id, version.value); closeModal(); await refresh(); } finally { b.disabled = false; }
  }, { className: 'primary' })));
}

function newServer() {
  const name = el('input', { id: 'n-name', value: 'My server', maxLength: 40 });
  const type = select([['paper', 'Paper'], ['vanilla', 'Vanilla'], ['fabric', 'Fabric'], ['neoforge', 'NeoForge']], 'paper', { id: 'n-type' });
  const version = el('select', { id: 'n-version' });
  const ram = el('input', { id: 'n-ram', type: 'number', min: 1, max: 64, value: 4 });
  const port = el('input', { id: 'n-port', type: 'number', min: 1024, max: 65535, value: Math.max(25564, ...servers.map((s) => s.port)) + 1 });
  const eula = el('input', { type: 'checkbox', id: 'n-eula' });
  const status = el('div', { className: 'dim', id: 'progress' });
  const create = el('button', { className: 'primary' }, 'Create');
  const cancel = btn('Cancel', closeModal);
  let asked = 0;
  const load = safely(async () => {
    const mine = ++asked;
    create.disabled = true;
    version.replaceChildren(el('option', {}, 'Loading...'));
    const list = await call('versions', type.value);
    if (mine !== asked) return;
    version.replaceChildren(...list.map((v) => el('option', { value: v }, v)));
    create.disabled = !list.length;
  });
  type.onchange = load;
  const row = (label, node) => [el('label', { htmlFor: node.id }, label), node];
  modal(el('h2', {}, 'New server'), el('form', { onsubmit: safely(async () => {
    create.disabled = cancel.disabled = true;
    try {
      const made = await call('create', { name: name.value, type: type.value, version: version.value, ram: ram.value, port: port.value, eula: eula.checked });
      closeModal();
      current = made.id; tab = 'Status';
      await refresh();
    } finally { create.disabled = cancel.disabled = false; }
  }) }, row('Name', name), row('Type', type), row('Version', version), row('Memory (GB)', ram), row('Port', port),
  el('div', { className: 'full row' }, toggle(eula), el('label', { htmlFor: 'n-eula' }, 'I accept the Minecraft EULA (aka.ms/MinecraftEULA)')),
  el('div', { className: 'row full' }, el('span', { className: 'grow' }, status), cancel, create)));
  load();
}

async function worldsTab(body, s) {
  const list = await call('worlds', s.id), stopped = s.state === 'stopped';
  body.append(el('div', { className: 'row' },
    btn('New world', () => askText('New world', '', 'Create', (n) => call('worldUse', s.id, n)), { className: 'primary', disabled: !stopped }),
    window.host.remote ? null : btn('Import .zip', async () => { await call('worldImport', s.id); await render(); }, { disabled: !stopped })),
  ...list.map((w) => el('div', { className: 'item' },
    el('span', { className: 'grow' }, w.name),
    el('span', { className: 'dim' }, [w.active ? 'IN USE' : '', w.made ? '' : 'NEW'].filter(Boolean).join(' \u00b7 ')),
    w.active ? null : btn('Use', async () => { await call('worldUse', s.id, w.name); await render(); }, { disabled: !stopped }),
    w.active ? null : btn('Delete', () => confirmBox(`Delete ${w.name}?`, 'Delete', async () => { await call('worldRemove', s.id, w.name); await render(); }), { className: 'danger', disabled: !stopped }))));
}

const VIEWS = {
  App: appTab,
  Worlds: worldsTab,
  Overview: overviewTab, 'Remote access': remoteTab, Status: statusTab, Console: consoleTab, Players: playersTab,
  Plugins: modsTab, Mods: modsTab, Files: filesTab, Backups: backupsTab, Schedule: scheduleTab,
  Configuration: configurationTab, Settings: settingsTab,
};
