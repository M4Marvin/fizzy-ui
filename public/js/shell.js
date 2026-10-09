/* Shell: header, J-menu, bottom bar (pins/search/notifications), shortcuts, toasts. */
const shell = (() => {
  const $ = (s, r) => (r || document).querySelector(s);
  const state = { me: null, projects: [], labels: [], handlers: {} };

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 2600);
  }
  function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function ago(iso) {
    const d = new Date(iso).getTime(); if (!d) return '';
    const mins = Math.max(0, (Date.now() - d) / 60000);
    if (mins < 60) return Math.floor(mins) + 'm ago';
    if (mins < 1440) return Math.floor(mins / 60) + 'h ago';
    return Math.floor(mins / 1440) + 'd ago';
  }

  // ---- pins (local, keyed by task id) ----
  const pins = {
    get key() { return 'fizzy-ui-pins'; },
    all() { try { return JSON.parse(localStorage.getItem(this.key) || '[]'); } catch { return []; } },
    has(id) { return this.all().some(p => p.id === id); },
    toggle(task, project) {
      let list = this.all();
      if (list.some(p => p.id === task.id)) list = list.filter(p => p.id !== task.id);
      else list.unshift({ id: task.id, title: task.title, project: project?.title || '', pid: project?.id });
      localStorage.setItem(this.key, JSON.stringify(list.slice(0, 30)));
      renderPins();
    },
  };
  async function renderPins() {
    const list = pins.all();
    $('#pins-count').textContent = list.length || '';
    $('#pins-dialog').innerHTML = list.length
      ? list.map(p => `<button class="tray-item" data-task="${p.id}"><div>${esc(p.title)}</div><div class="sub">#${p.id} · ${esc(p.project)}</div></button>`).join('')
      : '<div class="tray-item">No pinned cards. Open a card and hit Shift+P.</div>';
  }

  // ---- notifications ----
  async function renderNotifs() {
    let items = [];
    try { items = await api.notifications(); } catch { /* offline */ }
    const unread = items.filter(n => !n.read);
    $('#notifs-count').textContent = unread.length || '';
    $('#notifs-dialog').innerHTML =
      (unread.length ? `<button class="tray-item" data-readall><div>Mark all read</div></button>` : '') +
      (items.slice(0, 20).map(n => `<button class="tray-item" data-notif="${n.id}" data-task="${n.task_id || ''}">
        <div>${esc(n.title || n.name || 'Notification')}</div>
        <div class="sub">${esc(n.message || '')} · ${ago(n.created)}</div></button>`).join('')
        || '<div class="tray-item">All caught up.</div>');
  }

  // ---- search ----
  let searchIndex = [];
  async function buildIndex() {
    searchIndex = [];
    for (const p of state.projects) {
      try {
        const tasks = await api.projectTasks(p.id);
        tasks.forEach(t => searchIndex.push({ ...t, project: p.title, pid: p.id }));
      } catch { /* skip */ }
    }
  }
  function openSearch() {
    $('#search-open').hidden = true; $('#search-box').hidden = false;
    $('#search-input').value = ''; $('#search-results').hidden = true;
    $('#search-input').focus();
  }
  function closeSearch() {
    $('#search-box').hidden = true; $('#search-results').hidden = true;
    $('#search-open').hidden = false;
  }

  // ---- menu ----
  function renderMenu(filter = '') {
    const f = filter.toLowerCase();
    const match = s => !f || String(s).toLowerCase().includes(f);
    const boards = state.projects.filter(p => match(p.title));
    const tags = state.labels.filter(l => match(l.title));
    $('#menu-lists').innerHTML = `
      <div class="menu-section"><h3>Boards</h3><ul>
        ${boards.map(p => `<li><button data-board="${p.id}">📋 ${esc(p.title)}</button></li>`).join('') || '<li><button disabled>No matches</button></li>'}
      </ul></div>
      <div class="menu-section"><h3>Tags</h3><ul>
        ${tags.map(l => `<li><button data-label="${l.id}">🏷 ${esc(l.title)}</button></li>`).join('') || '<li><button disabled>No matches</button></li>'}
      </ul></div>`;
  }

  function toggleDialog(dlg, show) {
    if (show === undefined) show = !dlg.open;
    if (show) { dlg.showModal(); } else dlg.close();
  }

  function init() {
    // trays
    $('#pins-toggle').onclick = () => { const d = $('#pins-dialog'); d.hidden = !d.hidden; if (!d.hidden) renderPins(); };
    $('#notifs-toggle').onclick = async () => { const d = $('#notifs-dialog'); d.hidden = !d.hidden; if (!d.hidden) await renderNotifs(); };
    document.addEventListener('click', e => {
      const pt = e.target.closest('[data-task]');
      if (pt && pt.dataset.task) { cardModal.open(+pt.dataset.task); return; }
      if (e.target.closest('[data-readall]')) { api.readAllNotifications().then(renderNotifs); return; }
      const b = e.target.closest('[data-board]');
      if (b) { $('#menu-dialog').close(); go.board(+b.dataset.board); return; }
      const g = e.target.closest('[data-go]');
      if (g) { $('#menu-dialog').close(); go[g.dataset.go] && go[g.dataset.go](); return; }
    });
    // search
    $('#search-open').onclick = openSearch;
    $('#search-input').addEventListener('input', e => {
      const q = e.target.value.toLowerCase().trim();
      const box = $('#search-results');
      if (!q) { box.hidden = true; return; }
      const hits = searchIndex.filter(t => (t.title + ' ' + (t.description || '')).toLowerCase().includes(q)).slice(0, 15);
      box.innerHTML = hits.map(t => `<button data-task="${t.id}"><b>#${t.id}</b> ${esc(t.title)} <span class="sub">· ${esc(t.project)}</span></button>`).join('') || '<button disabled>No matches</button>';
      box.hidden = false;
    });
    $('#search-input').addEventListener('keydown', e => {
      if (e.key === 'Escape') closeSearch();
      if (e.key === 'Enter') { const first = $('#search-results button[data-task]'); if (first) first.click(); }
    });
    // menu
    $('#menu-trigger').onclick = () => { renderMenu(); $('#menu-filter').value = ''; toggleDialog($('#menu-dialog'), true); setTimeout(() => $('#menu-filter').focus(), 50); };
    $('#menu-filter').addEventListener('input', e => renderMenu(e.target.value));
    // global shortcuts
    document.addEventListener('keydown', e => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); $('#menu-trigger').click(); return; }
      if (typing) { if (e.key === 'Escape') document.activeElement.blur(); return; }
      const k = e.key;
      if (k === 'j' || k === 'J') $('#menu-trigger').click();
      else if (k === 'k' || k === 'K') ($('#search-box').hidden ? openSearch() : closeSearch());
      else if (k === 'n' || k === 'N') $('#notifs-toggle').click();
      else if (k === 'p' || k === 'P') { if (!e.shiftKey) $('#pins-toggle').click(); }
      else if (state.handlers.key) state.handlers.key(e);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSearch(); $('#pins-dialog').hidden = true; $('#notifs-dialog').hidden = true; } });
  }

  return { state, init, toast, esc, ago, pins, renderPins, renderNotifs, buildIndex, renderMenu, toggleDialog };
})();
