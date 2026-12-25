window.host.on(async (event, data) => {
  if (event === 'log' && data.id === current && tab === 'Console') {
    const out = $('#console');
    if (!out || data.n <= Number(out.dataset.last)) return;
    const bottom = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    out.append(consoleLine(data.line));
    while (out.children.length > 1500) out.firstChild.remove();
    if (bottom) out.scrollTop = out.scrollHeight;
  } else if (event === 'status') {
    const s = servers.find((x) => x.id === data.id);
    // A server made from another device is not in the list yet.
    if (!s) return;
    const changed = s.state !== data.state;
    Object.assign(s, { state: data.state, players: data.players });
    // The problem and internet address are not in the event, so fetch them.
    const fresh = (await call('list').catch(() => [])).find((x) => x.id === data.id);
    if (fresh) Object.assign(s, { internet: fresh.internet, problem: fresh.problem, port: fresh.port, address: fresh.address });
    if (data.state === 'running' && !s.started) s.started = Date.now();
    if (data.state === 'stopped') s.started = null;
    sidebar();
    head();
    // Editors and forms are left alone so typing is not lost.
    const live = ['Worlds', 'Overview', 'Status', 'Console', 'Players', 'Mods', 'Plugins', 'Backups'].includes(tab);
    if (live && (changed || tab !== 'Console') && (!current || data.id === current) && !document.activeElement?.matches('main input')) await render();
    else navbar();
  } else if (event === 'update') {
    toast('Update ready', true);
    if (tab === 'App') await render();
  } else if (event === 'progress') {
    const p = $('#progress');
    if (!p) return;
    if (data.line) p.dataset.step = data.line;
    p.textContent = `${p.dataset.step || ''}${data.pct >= 0 ? ` ${data.pct}%` : ''}`;
  }
});

// Graphs and tiles refresh on their own without rebuilding the rest of the window.
setInterval(async () => {
  if ($('#signin') || !$('#modal').hidden || !['Status', 'Overview'].includes(tab)) return;
  const body = el('div', { className: 'body' });
  const at = `${current}/${tab}`, top = $('#main .body')?.scrollTop || 0;
  try { await VIEWS[tab](body, server()); } catch { return; }
  if (`${current}/${tab}` !== at) return;
  $('#main').replaceChildren(body);
  body.scrollTop = top;
}, 2500);

document.addEventListener('click', (e) => { if (!e.target.closest('#more') && $('#more-menu')) $('#more-menu').hidden = true; });
window.addEventListener('resize', navbar);
document.addEventListener('keydown', (e) => {
  // Escape closes a box, unless it is busy creating or updating something.
  if (e.key === 'Escape' && !$('#modal').hidden && !$('#modal button:disabled')) closeModal();
});
if (window.host.titlebar) document.body.classList.add('framed');
$('#new').onclick = newServer;
$('#new').prepend(icon('New server'));
$('#dash').prepend(icon('Overview'));
$('#dash').onclick = () => open(null, 'Overview');
safely(refresh)();
