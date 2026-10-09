/* Home view + board kanban view (Fizzy zones over Vikunja buckets). */
const boardView = (() => {
  const $ = (s, r) => (r || document).querySelector(s);
  const COLORS = ['#89b4fa', '#a6e3a1', '#f9e2af', '#cba6f7', '#f5c2e7', '#94e2d5', '#fab387', '#89dceb'];
  const cache = { pid: null, view: null, buckets: [], placed: new Map(), done: [] };

  function setHeader(title, actionsHtml = '') {
    $('#header-title').textContent = title;
    $('#header-actions').innerHTML = actionsHtml;
  }
  function bucketColor(b, zone, idx) {
    if (zone === 'notnow') return '#6c7086';
    if (zone === 'maybe') return '#89b4fa';
    return COLORS[idx % COLORS.length];
  }
  function initials(name) { return (name || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }

  // ---------- home ----------
  async function home() {
    shell.state.handlers.key = e => {
      if (e.key === 'b' || e.key === 'B') addBoard();
      if (e.key === 'c' || e.key === 'C') addCard();
    };
    setHeader('Home', `<button class="btn" id="h-add-card">Add a card <kbd>C</kbd></button><button class="btn primary" id="h-add-board">Add a board <kbd>B</kbd></button>`);
    $('#h-add-board').onclick = addBoard;
    $('#h-add-card').onclick = addCard;
    const main = $('#main');
    main.innerHTML = `<div class="home-boards" id="home-boards"></div><h2 class="section-title">Recently updated</h2><ul class="activity-list" id="activity"></ul>`;
    const tiles = await Promise.all(shell.state.projects.map(async p => {
      let n = 0;
      try { n = (await api.projectTasks(p.id)).filter(t => !t.done).length; } catch { /* */ }
      return `<button class="board-tile" data-board="${p.id}"><h2>${shell.esc(p.title)}</h2><div class="meta">${n} open</div></button>`;
    }));
    $('#home-boards').innerHTML = tiles.join('') || '<p>No boards yet. Hit B.</p>';
    main.querySelectorAll('[data-board]').forEach(b => (b.onclick = () => go.board(+b.dataset.board)));
    const all = [];
    for (const p of shell.state.projects) {
      try { (await api.projectTasks(p.id)).slice(0, 6).forEach(t => all.push({ ...t, project: p.title, pid: p.id })); } catch { /* */ }
    }
    all.sort((a, b) => new Date(b.updated) - new Date(a.updated));
    $('#activity').innerHTML = all.slice(0, 20).map(t =>
      `<li><button data-task="${t.id}"><span class="when">${shell.ago(t.updated)}</span><span><b>${shell.esc(t.project)}</b> — ${shell.esc(t.title)}</span></button></li>`).join('');
    shell.buildIndex();
  }

  // ---------- board ----------
  async function show(pid) {
    const project = shell.state.projects.find(p => p.id === pid);
    if (!project) return go.home();
    const view = await api.kanbanView(pid);
    if (!view) { shell.toast('No kanban view on this project'); return go.home(); }
    cache.pid = pid; cache.view = view;
    const [buckets, placed] = await Promise.all([api.buckets(pid, view.id), api.bucketsWithTasks(pid, view.id)]);
    cache.buckets = buckets;
    cache.placed = new Map();
    placed.forEach(b => (b.tasks || []).forEach(t => cache.placed.set(t.id, b.id)));
    const allTasks = await api.projectTasks(pid);
    cache.done = allTasks.filter(t => t.done);
    const byBucket = new Map(placed.map(b => [b.id, b.tasks || []]));
    // unplaced open tasks -> Maybe?
    const placedIds = new Set(cache.placed.keys());
    const orphans = allTasks.filter(t => !t.done && !placedIds.has(t.id));

    shell.state.handlers.key = e => {
      if (e.key === 'c' || e.key === 'C') addCard(pid);
      if (e.key === '[') moveFocused(-1);
      if (e.key === ']') closeFocused();
    };
    setHeader(project.title, `<button class="btn" id="b-add-card">Add a card <kbd>C</kbd></button>`);
    $('#b-add-card').onclick = () => addCard(pid);

    const notNow = buckets.find(b => /not now/i.test(b.title));
    const maybe = buckets.find(b => /maybe/i.test(b.title));
    const rest = buckets.filter(b => b !== notNow && b !== maybe && !/^(done|completed|archived|read)$/i.test(b.title));
    const collapsed = JSON.parse(localStorage.getItem('fizzy-ui-collapsed') || '{}');

    const colHtml = (b, tasks, zone, color) => {
      const isCollapsed = !!collapsed[`${pid}:${b.id}`];
      return `<section class="cards ${isCollapsed ? 'collapsed' : ''}" style="--card-color:${color}" data-bucket="${b.id}" data-zone="${zone}">
        <div class="cards-header">
          <button class="icon-btn" data-colmenu="${b.id}" title="Column options">⋯</button>
          <h2 class="cards-title">${shell.esc(b.title)}</h2>
          <span style="display:flex;gap:.2rem;align-items:center"><span class="count-pill" data-count>${tasks.length > 99 ? '99+' : tasks.length}</span>
          <button class="icon-btn" data-collapse="${b.id}" title="Expand/collapse">⇄</button></span>
        </div>
        <div class="cards-list" data-drop="${b.id}">${tasks.map(t => cardHtml(t, false, project.title, color)).join('')}</div>
        <button class="cards-add" data-addcard="${b.id}">+ Add a card</button>
      </section>`;
    };
    const maybeTasks = [...(maybe ? byBucket.get(maybe.id) || [] : []), ...orphans.filter(t => !maybe || true)].filter((t, i, a) => a.indexOf(t) === i);
    $('#main').innerHTML = `<div class="card-columns">
      <div class="zone-left">${notNow ? colHtml(notNow, byBucket.get(notNow.id) || [], 'notnow', bucketColor(notNow, 'notnow')) : ''}</div>
      <div class="zone-mid">${maybe ? colHtml(maybe, maybeTasks, 'maybe', bucketColor(maybe, 'maybe')) : ''}</div>
      <div class="zone-right">
        ${rest.map((b, i) => colHtml(b, byBucket.get(b.id) || [], 'col', bucketColor(b, 'col', i))).join('')}
        ${!maybe && orphans.length ? `<section class="cards" data-zone="maybe" style="--card-color:#4f9cf9"><div class="cards-header"><h2 class="cards-title">Maybe?</h2><span class="count-pill">${orphans.length}</span></div><div class="cards-list" data-drop="">${orphans.map(t => cardHtml(t, false, project.title, '#4f9cf9')).join('')}</div><button class="cards-add" data-addcard="">+ Add a card</button></section>` : ''}
        <section class="cards" data-zone="done" style="--card-color:#585b70"><div class="cards-header"><h2 class="cards-title">Done</h2><span class="count-pill">${cache.done.length}</span></div>
        <div class="cards-list">${cache.done.map(t => cardHtml(t, true, project.title, '#585b70')).join('')}</div></section>
        <button class="new-column" id="add-col" title="Add column">+</button>
      </div>
    </div>`;
    wireBoard(pid, view);
  }

  function stepCount(desc) {
    const m = String(desc || '').match(/^\s*[-*]\s*\[( |x|X)\]/gim) || [];
    return { done: m.filter(x => /\[x\]/i.test(x)).length, total: m.length };
  }
  function cardHtml(t, isDone, pname, color) {
    const steps = stepCount(t.description);
    const labels = (t.labels || []).map(l => `<span class="tag">${shell.esc(l.title)}</span>`).join(' ');
    const assignees = (t.assignees || []).map(a => `<span class="avatar" title="${shell.esc(a.username)}">${initials(a.name || a.username)}</span>`).join('');
    return `<article class="card ${t.is_favorite ? 'golden' : ''} ${isDone ? 'done-card' : ''}" style="--card-color:${color || '#8a8a8a'}" draggable="true" data-task-card="${t.id}" tabindex="0">
      ${isDone ? '<span class="stamp done">Done</span>' : ''}
      <div class="card-head"><span class="board-chip">${shell.esc(pname || '')}</span>${labels}</div>
      <h3 class="card-title"><a href="#" data-task="${t.id}">${shell.esc(t.title)}</a></h3>
      <div class="card-meta">
        ${assignees ? `<span class="avatar-stack">${assignees}</span>` : ''}
        ${steps.total ? `<span>☑ ${steps.done}/${steps.total}</span>` : ''}
        <span>#${t.id}</span>
      </div>
    </article>`;
  }

  function wireBoard(pid, view) {
    document.querySelectorAll('#main [data-collapse]').forEach(b => (b.onclick = () => {
      const key = 'fizzy-ui-collapsed';
      const c = JSON.parse(localStorage.getItem(key) || '{}');
      const id = `${pid}:${b.dataset.collapse}`;
      c[id] = !c[id]; localStorage.setItem(key, JSON.stringify(c));
      b.closest('.cards').classList.toggle('collapsed');
    }));
    document.querySelectorAll('#main [data-addcard]').forEach(b => (b.onclick = () => addCard(pid, b.dataset.addcard || undefined)));
    document.querySelectorAll('#main [data-colmenu]').forEach(b => (b.onclick = () => colMenu(pid, view, +b.dataset.colmenu)));
    $('#add-col').onclick = () => colCreate(pid, view);
    // drag and drop
    document.querySelectorAll('#main [data-task-card]').forEach(card => {
      card.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/task-id', card.dataset.taskCard);
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      card.addEventListener('click', e => { if (e.target.closest('a')) { e.preventDefault(); cardModal.open(+card.dataset.taskCard); } });
    });
    document.querySelectorAll('#main [data-drop]').forEach(zone => {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
      zone.addEventListener('drop', async e => {
        e.preventDefault(); zone.classList.remove('dragover');
        const tid = +e.dataTransfer.getData('text/task-id');
        const bid = zone.dataset.drop;
        if (!bid) { shell.toast('Create a Maybe? bucket or drop on a real column'); return; }
        try { await api.placeTask(pid, view.id, +bid, tid); shell.toast('Moved'); show(pid); }
        catch (err) { shell.toast('Move failed: ' + err.message); }
      });
    });
  }

  // ---------- mutations ----------
  function formDialog(html) {
    $('#form-body').innerHTML = html;
    const d = $('#form-dialog');
    if (!d.open) d.showModal();
    return d;
  }
  async function addBoard() {
    const d = formDialog(`<form id="f" class="form-grid"><div class="form-row"><label>Board name</label>
      <input class="text-in" name="title" required autofocus></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Add board</button></div></form>`);
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const title = new FormData(e.target).get('title');
      const p = await api.createProject(title);
      const v = await api.kanbanView(p.id).catch(() => null);
      if (v) {
        for (const b of ['Todo', 'Doing', 'Completed']) await api.createBucket(p.id, v.id, b).catch(() => {});
        const bk = await api.buckets(p.id, v.id);
        const get = n => bk.find(x => x.title === n)?.id;
        if (get('Todo') && get('Completed')) await api.updateView(p.id, v.id, { default_bucket_id: get('Todo'), done_bucket_id: get('Completed') }).catch(() => {});
      }
      shell.state.projects = await api.projects();
      d.close(); shell.toast('Board added'); go.board(p.id);
    };
  }
  async function addCard(pid, bucketId) {
    pid = pid || shell.state.projects[0]?.id;
    if (!pid) return shell.toast('Create a board first (B)');
    const d = formDialog(`<form id="f" class="form-grid"><div class="form-row"><label>Card title</label>
      <input class="text-in" name="title" required autofocus></div>
      <div class="form-row"><label>Details (markdown, - [ ] steps welcome)</label>
      <textarea class="text-in" name="desc"></textarea></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Add card</button></div></form>`);
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const t = await api.createTask(pid, { title: fd.get('title'), description: fd.get('desc') || '' });
      if (bucketId && cache.view) await api.placeTask(pid, cache.view.id, +bucketId, t.id).catch(() => {});
      d.close(); shell.toast('Card added'); show(pid);
    };
  }
  async function colCreate(pid, view) {
    const name = prompt('Column name:');
    if (!name) return;
    const b = await api.createBucket(pid, view.id, name);
    shell.toast('Column added'); show(pid);
  }
  async function colMenu(pid, view, bid) {
    const b = cache.buckets.find(x => x.id === bid);
    const d = formDialog(`<div class="form-grid"><div class="form-row"><label>Rename column</label>
      <input class="text-in" id="cn" value="${shell.esc(b?.title || '')}"></div>
      <div class="form-actions"><button class="btn danger" id="cdel">Delete</button>
      <span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="csave">Save</button></div></div>`);
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelector('#csave').onclick = async () => { await api.updateBucket(pid, view.id, bid, { title: d.querySelector('#cn').value }); d.close(); show(pid); };
    d.querySelector('#cdel').onclick = async () => {
      if (!confirm('Delete this column? Its cards move back to unplaced.')) return;
      await api.deleteBucket(pid, view.id, bid); d.close(); show(pid);
    };
  }
  function focusedCard() { return document.activeElement?.closest?.('[data-task-card]'); }
  async function moveFocused() { shell.toast('Drag the card, or open it and pick a column'); }
  async function closeFocused() {
    const c = focusedCard(); if (!c) return;
    if (!confirm('Mark done?')) return;
    await api.updateTask(+c.dataset.taskCard, { done: true });
    shell.toast('Done'); show(cache.pid);
  }

  return { home, show, addBoard, addCard, COLORS };
})();
