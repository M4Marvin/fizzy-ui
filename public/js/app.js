/* Boot, login, routing. */
const go = {
  async home() { location.hash = '#/'; },
  async board(pid) { location.hash = '#/board/' + pid; },
  async assigned() {
    location.hash = '#/';
    setTimeout(async () => {
      const me = shell.state.me;
      const hits = [];
      for (const p of shell.state.projects) {
        try { (await api.projectTasks(p.id)).filter(t => !t.done && (t.assignees || []).some(a => a.id === me.id)).forEach(t => hits.push({ ...t, project: p.title })); } catch { /* */ }
      }
      document.querySelector('#main').innerHTML = `<h2 class="section-title">Assigned to you</h2><ul class="activity-list">` +
        hits.map(t => `<li><button data-task="${t.id}"><b>${shell.esc(t.project)}</b> — ${shell.esc(t.title)}</button></li>`).join('') + `</ul>`;
    }, 50);
  },
  async added() { location.hash = '#/'; },
};

async function route() {
  const h = location.hash || '#/';
  const m = h.match(/^#\/board\/(\d+)/);
  document.querySelector('#header').hidden = false;
  document.querySelector('#bar').hidden = false;
  if (m) await boardView.show(+m[1]).catch(e => shell.toast(e.message));
  else await boardView.home().catch(e => shell.toast(e.message));
}

function loginView(msg = '') {
  document.querySelector('#header').hidden = true;
  document.querySelector('#bar').hidden = true;
  document.querySelector('#main').innerHTML = `<div class="login-wrap">
    <div class="logo">※</div><h1>Get into Fizzy</h1>
    <form class="login-card" id="login-form">
      <div class="form-row"><label>Username</label><input class="text-in" name="u" autocomplete="username" required></div>
      <div class="form-row"><label>Password</label><input class="text-in" type="password" name="p" autocomplete="current-password" required></div>
      <div class="form-row"><label>Authenticator code <small>(only if you use 2FA)</small></label><input class="text-in" name="t" inputmode="numeric" placeholder="123456"></div>
      <div class="error">${shell.esc(msg)}</div>
      <button class="btn primary">Let's go</button>
    </form></div>`;
  document.querySelector('#login-form').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.login(fd.get('u'), fd.get('p'), fd.get('t') || undefined);
      await boot();
    } catch (err) { loginView(err.code === 401 ? 'Wrong username or password.' : err.message); }
  };
}

async function boot() {
  try {
    shell.state.me = await api.me();
  } catch {
    loginView(); return;
  }
  shell.state.projects = await api.projects().catch(() => []);
  shell.state.labels = await api.labels().catch(() => []);
  shell.init();
  shell.renderPins();
  shell.renderNotifs();
  window.addEventListener('hashchange', route);
  await route();
}
document.addEventListener('DOMContentLoaded', boot);
