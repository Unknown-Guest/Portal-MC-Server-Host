const $ = (s) => document.querySelector(s);
const call = (name, ...args) => window.host.call(name, ...args);
let servers = [], current = null, tab = 'Status', cwd = '';

// Text is always added as text, never as HTML: server output includes player chat.
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter((k) => k !== null && k !== false && k !== undefined));
  return node;
}
function toast(msg, good = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = good ? 'good' : '';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 6000);
}
const safely = (fn) => async (e) => {
  e?.preventDefault?.();
  try { await fn(e); } catch (err) { toast(err.message); }
};
const btn = (label, onclick, props = {}) => el('button', { type: 'button', ...props, onclick: safely(onclick) }, icon(label), el('span', {}, label));
const empty = (name, text) => el('div', { className: 'empty' }, icon(name), el('div', {}, text));
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const join = (a, b) => (a ? `${a}/${b}` : b);
const server = () => servers.find((s) => s.id === current);
const toggle = (input) => el('span', { className: 'toggle-switch' }, input, el('span', { className: 'toggle-slider' }));
const select = (options, value, props = {}) => {
  const node = el('select', props, options.map((o) => (Array.isArray(o) ? el('option', { value: o[0] }, o[1]) : el('option', { value: o }, o))));
  if (value !== undefined) node.value = value;
  return node;
};

function modal(...kids) {
  $('#modal').replaceChildren(el('div', { className: 'box' }, ...kids));
  $('#modal').hidden = false;
}
const closeModal = () => ($('#modal').hidden = true);
const buttons = (...kids) => el('div', { className: 'row' }, el('span', { className: 'grow' }), btn('Cancel', closeModal), ...kids);
function confirmBox(title, label, action) {
  modal(el('h2', {}, title), buttons(btn(label, async () => { closeModal(); await action(); }, { className: 'danger' })));
}
function askText(title, value, label, action) {
  const input = el('input', { value, ariaLabel: title });
  const ok = async () => { await action(input.value.trim()); closeModal(); await render(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') safely(ok)(); };
  modal(el('h2', {}, title), input, buttons(btn(label, ok, { className: 'primary' })));
  input.focus();
}

function open(id, name = 'Status') { current = id; tab = name; cwd = ''; return refresh(); }

function sidebar() {
  $('#dash').className = `server${current ? '' : ' on'}`;
  $('#servers').replaceChildren(...servers.map((s) => el('button', {
    className: `server${s.id === current ? ' on' : ''}`,
    onclick: () => open(s.id),
  }, el('span', { className: `dot ${s.state}` }), el('span', {}, s.name), el('small', {}, `${s.type} ${s.version} \u00b7 ${s.state}`))));
}

async function refresh() {
  servers = await call('list');
  if (!server()) current = null;
  await render();
}

function head() {
  const s = server();
  $('#header-title').textContent = s ? s.name : 'HOST';
  $('#header-sub').textContent = s
    ? `${s.state} \u00b7 ${s.address} \u00b7 ${s.players.length} online`
    : `${servers.length} server${servers.length === 1 ? '' : 's'} \u00b7 ${servers.filter((x) => x.state === 'running').length} running`;
}

function tabNames(s) {
  if (!s) return ['Overview', ...(window.host.remote ? [] : ['Remote access', 'App'])];
  const mods = s.type === 'vanilla' ? [] : [s.type === 'paper' ? 'Plugins' : 'Mods'];
  return ['Status', 'Console', 'Players', ...mods, 'Worlds', 'Files', 'Backups', 'Schedule', 'Configuration', 'Settings'];
}

const PHONE = '(max-width: 700px), (max-height: 500px) and (pointer: coarse)';
function navbar() {
  const s = server(), nav = $('#navbar');
  const tabs = tabNames(s).map((n) => btn(n, () => { tab = n; cwd = ''; return render(); }, { className: `tab${n === tab ? ' on' : ''}` }));
  const run = [];
  if (s) {
    const stopped = s.state === 'stopped', running = s.state === 'running', busy = s.state === 'updating';
    run.push(
      btn('Start', () => call('start', s.id), { className: 'run', disabled: !stopped }),
      btn('Restart', () => call('restart', s.id), { className: 'run', disabled: !running }),
      btn('Stop', () => call('stop', s.id), { className: 'run', disabled: stopped || busy || s.state === 'stopping' }),
      btn('Kill', () => confirmBox('Force stop without saving?', 'Force stop', () => call('kill', s.id)), { className: 'run danger', disabled: stopped || busy }));
  }
  const menu = el('div', { id: 'more-menu', hidden: true });
  const more = btn('\u2026', () => { menu.hidden = !menu.hidden; }, { className: 'tab', id: 'more', ariaLabel: 'More', hidden: true });
  // On a phone the run buttons get their own row so the tabs keep theirs.
  const narrow = window.matchMedia('(max-width: 900px) and (min-height: 501px), (max-width: 700px)').matches;
  const phone = window.matchMedia(PHONE).matches;
  const scrolled = nav.scrollLeft;
  $('#runbar').replaceChildren(...(narrow ? run : []));
  $('#runbar').hidden = !narrow || !run.length;
  $('#header-actions').replaceChildren(...(narrow ? [] : run));
  nav.replaceChildren(...tabs, more);
  $('#content').querySelector('#more-menu')?.remove();
  $('#content').append(menu);
  // Tabs that do not fit move into the "…" menu.
  for (let i = tabs.length - 1; i >= 0 && !phone && nav.scrollWidth > nav.clientWidth; i--) {
    more.hidden = false;
    menu.prepend(tabs[i]);
  }
  if (menu.querySelector('.on')) more.classList.add('on');
  menu.style.left = `${Math.max(0, Math.min(more.offsetLeft, nav.clientWidth - 190))}px`;
  // Phones swipe through the tabs; bring a newly chosen one into view.
  nav.scrollLeft = scrolled;
  if (phone && navbar.shown !== `${current}/${tab}`) nav.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  navbar.shown = `${current}/${tab}`;
}

async function render() {
  const s = server();
  if (!tabNames(s).includes(tab)) tab = tabNames(s)[0];
  sidebar();
  head();
  navbar();
  // Only a change of screen animates; a refresh of the same one stays still.
  const where = `${current}/${tab}`;
  const body = el('div', { className: where === render.last ? 'body' : 'body enter' });
  render.last = where;
  $('#main').replaceChildren(body);
  const view = VIEWS[tab];
  try { await view(body, s); } catch (err) { toast(err.message); }
}
