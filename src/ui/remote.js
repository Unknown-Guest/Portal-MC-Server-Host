// Used only when the page is opened in a browser: the desktop app provides window.host itself.
if (!window.host) {
  let token = sessionStorage.getItem('token'), listener = () => {}, since = -1, asking = null;
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  // Notes where the event list is up to, so nothing that happens after signing in is missed.
  const sync = async () => {
    const r = await fetch('/api/events?since=-1', { headers: { Authorization: `Bearer ${token}` } });
    if (r.ok) since = (await r.json()).seq;
  };
  const signIn = () => (asking ||= new Promise((resolve) => {
    const form = document.createElement('form');
    form.id = 'signin';
    const input = Object.assign(document.createElement('input'), { type: 'password', placeholder: 'Password', ariaLabel: 'Password' });
    const button = Object.assign(document.createElement('button'), { className: 'primary', textContent: 'Sign in' });
    const error = Object.assign(document.createElement('div'), { className: 'error' });
    form.append(input, button, error);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const r = await post('/api/login', { password: input.value });
      if (!r.token) { error.textContent = r.error; return; }
      token = r.token;
      sessionStorage.setItem('token', token);
      await sync();
      form.remove();
      asking = null;
      resolve();
    };
    document.body.append(form);
    input.focus();
  }));
  window.host = {
    remote: true,
    async call(name, ...args) {
      let r = await post('/api/call', { name, args });
      if (r.status === 401) { await signIn(); r = await post('/api/call', { name, args }); }
      if (r.error) throw new Error(r.error);
      return r.value;
    },
    on(fn) { listener = fn; },
  };
  if (token) sync();
  window.host.signOut = async () => {
    await post('/api/logout', {});
    sessionStorage.removeItem('token');
    location.reload();
  };
  setInterval(async () => {
    if (!token || asking || since < 0) return;
    const r = await fetch(`/api/events?since=${since}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return;
    const data = await r.json();
    since = data.seq;
    data.events.forEach((e) => listener(e.name, e.data));
  }, 1000);
}
