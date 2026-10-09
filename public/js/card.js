/* Card detail modal: edit, steps, comments, labels, moves, actions. */
const cardModal = (() => {
  const $ = (s, r) => (r || document).querySelector(s);
  let task = null, project = null, viewBuckets = [];

  async function open(tid) {
    task = await api.getTask(tid);
    project = shell.state.projects.find(p => p.id === task.project_id);
    const view = await api.kanbanView(task.project_id).catch(() => null);
    viewBuckets = view ? await api.buckets(task.project_id, view.id) : [];
    task._view = view;
    render();
    const d = $('#card-dialog');
    if (!d.open) d.showModal();
  }

  function parseSteps(desc) {
    const lines = String(desc || '').split('\n');
    return lines.map((ln, i) => {
      const m = ln.match(/^(\s*[-*]\s*)\[( |x|X)\](.*)$/);
      return m ? { i, check: m[1], done: m[2] !== ' ', text: m[3] } : null;
    });
  }
  async function toggleStep(i) {
    const lines = String(task.description || '').split('\n');
    const m = lines[i].match(/^(\s*[-*]\s*)\[( |x|X)\](.*)$/);
    if (m) lines[i] = `${m[1]}[${m[2] === ' ' ? 'x' : ' '}]${m[3]}`;
    task = await api.updateTask(task.id, { title: task.title, description: lines.join('\n') });
    render();
  }

  function render() {
    const steps = parseSteps(task.description);
    const hasSteps = steps.some(Boolean);
    const labels = (task.labels || []).map(l => `<span class="tag">${shell.esc(l.title)}</span>`).join(' ');
    const desc = String(task.description || '').replace(/^\s*[-*]\s*\[[ xX]\].*$/gim, '').trim();
    $('#card-body').innerHTML = `<div class="perma">
      <div class="rail">
        <button class="icon-btn ${task.is_favorite ? 'on' : ''}" id="c-gold" title="Golden ticket (Shift+G)">🎫</button>
      </div>
      <div class="perma-card">
        <div class="card-head"><span class="board-chip">${shell.esc(project?.title || '')}</span>${labels}</div>
        <h2 class="perma-title">${shell.esc(task.title)}</h2>
        <div class="perma-desc">${shell.esc(desc) || '<i>No description</i>'}</div>
        ${hasSteps ? `<ol class="steps">${steps.map(s => s ? `<li><input type="checkbox" data-step="${s.i}" ${s.done ? 'checked' : ''}><span class="${s.done ? 'done-t' : ''}">${shell.esc(s.text.trim())}</span></li>` : '').join('')}</ol>
        <div class="step-add"><input class="text-in" id="step-new" placeholder="Add a step…"><button class="btn" id="step-add">Add</button></div>` : ''}
        <ul class="stages">${viewBuckets.map(b => `<li><button data-move="${b.id}">→ ${shell.esc(b.title)}</button></li>`).join('')}</ul>
        <div class="card-meta">#${task.id} · updated ${shell.ago(task.updated)} · ${task.done ? 'Done' : 'Open'}</div>
        <div class="comments" id="comments"></div>
        <div class="composer"><textarea class="text-in" id="comment-new" placeholder="Write a comment… (Ctrl+Enter to post)"></textarea>
        <div><button class="btn primary" id="comment-post">Comment</button></div></div>
      </div>
      <div class="rail">
        <button class="icon-btn" id="c-edit" title="Edit (E)">✎</button>
        <button class="icon-btn" id="c-done" title="Done (D)">${task.done ? '↩' : '✔'}</button>
        <button class="icon-btn" id="c-pin" title="Pin (Shift+P)">📌</button>
        <button class="icon-btn" id="c-watch" title="Watch (Shift+N)">👁</button>
        <button class="icon-btn" id="c-me" title="Assign to me (M)">🙋</button>
        <button class="icon-btn" id="c-label" title="Tags (T)">🏷</button>
        <button class="icon-btn" id="c-del" title="Delete">🗑</button>
      </div>
    </div>`;
    wire();
    loadComments();
  }

  async function loadComments() {
    const cs = await api.comments(task.id).catch(() => []);
    $('#comments').innerHTML = cs.map(c => `<div class="comment"><div class="who">${shell.esc(c.author?.username || '?')} · ${shell.ago(c.created)}</div><div class="body">${shell.esc(c.comment)}</div></div>`).join('');
  }

  function wire() {
    document.querySelectorAll('#card-body [data-step]').forEach(cb => (cb.onchange = () => toggleStep(+cb.dataset.step)));
    const addStep = async () => {
      const v = $('#step-new').value.trim(); if (!v) return;
      const desc = (task.description || '') + `\n- [ ] ${v}`;
      task = await api.updateTask(task.id, { title: task.title, description: desc });
      render(); if (boardView && task.project_id) boardView.show(task.project_id).catch(() => {});
    };
    $('#step-add') && ($('#step-add').onclick = addStep);
    document.querySelectorAll('#card-body [data-move]').forEach(b => (b.onclick = async () => {
      await api.placeTask(task.project_id, task._view.id, +b.dataset.move, task.id);
      $('#card-dialog').close(); shell.toast('Moved'); boardView.show(task.project_id);
    }));
    $('#comment-post').onclick = async () => {
      const v = $('#comment-new').value.trim(); if (!v) return;
      await api.addComment(task.id, v); $('#comment-new').value = ''; loadComments();
    };
    $('#comment-new').addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('#comment-post').click();
    });
    $('#c-edit').onclick = () => editForm();
    $('#c-done').onclick = async () => {
      task = await api.updateTask(task.id, { done: !task.done });
      $('#card-dialog').close(); shell.toast(task.done ? 'Done' : 'Reopened'); boardView.show(task.project_id);
    };
    $('#c-gold').onclick = async () => {
      task = await api.updateTask(task.id, { is_favorite: !task.is_favorite });
      render(); boardView.show(task.project_id).catch(() => {});
    };
    $('#c-pin').onclick = () => { shell.pins.toggle(task, project); shell.toast(shell.pins.has(task.id) ? 'Pinned' : 'Unpinned'); };
    $('#c-watch').onclick = async () => {
      try { await api.subscribe(task.id, true); shell.toast('Watching'); }
      catch { await api.subscribe(task.id, false); shell.toast('Unwatched'); }
    };
    $('#c-me').onclick = async () => {
      const me = shell.state.me;
      const assigned = (task.assignees || []).some(a => a.id === me.id);
      await api.toggleAssignee(task.id, me.id, assigned);
      task = await api.getTask(task.id); render(); shell.toast(assigned ? 'Unassigned' : 'Assigned to you');
    };
    $('#c-label').onclick = () => labelForm();
    $('#c-del').onclick = async () => {
      if (!confirm('Delete this card?')) return;
      await api.deleteTask(task.id);
      $('#card-dialog').close(); shell.toast('Deleted'); boardView.show(task.project_id);
    };
  }

  function editForm() {
    $('#form-body').innerHTML = `<form id="f" class="form-grid">
      <div class="form-row"><label>Title</label><input class="text-in" name="title" value="${shell.esc(task.title)}" required></div>
      <div class="form-row"><label>Description (markdown)</label><textarea class="text-in" name="desc">${shell.esc(task.description || '')}</textarea></div>
      <div class="form-row"><label>Due date</label><input class="text-in" type="date" name="due" value="${(task.due_date || '').slice(0, 10)}"></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`;
    const d = $('#form-dialog'); d.showModal();
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      task = await api.updateTask(task.id, {
        title: fd.get('title'), description: fd.get('desc'),
        due_date: fd.get('due') ? new Date(fd.get('due') + 'T12:00:00Z').toISOString() : null,
      });
      d.close(); render(); boardView.show(task.project_id).catch(() => {});
    };
  }

  async function labelForm() {
    const all = shell.state.labels;
    const mine = new Set((task.labels || []).map(l => l.id));
    $('#form-body').innerHTML = `<div class="form-grid"><div class="form-row"><label>Tags (click to toggle)</label>
      <div>${all.map(l => `<button class="btn" data-lab="${l.id}" style="${mine.has(l.id) ? 'border-color:var(--link);font-weight:800' : ''}">${shell.esc(l.title)}</button>`).join('')}</div></div>
      <div class="form-row"><label>New tag</label><div class="step-add"><input class="text-in" id="lab-new"><button class="btn" id="lab-add">Add</button></div></div>
      <div class="form-actions"><button class="btn primary" data-close>Done</button></div></div>`;
    const d = $('#form-dialog'); d.showModal();
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelectorAll('[data-lab]').forEach(b => (b.onclick = async () => {
      const id = +b.dataset.lab;
      mine.has(id) ? mine.delete(id) : mine.add(id);
      await api.setTaskLabels(task.id, [...mine]);
      task = await api.getTask(task.id); shell.state.labels = await api.labels();
      d.close(); render();
    }));
    d.querySelector('#lab-add').onclick = async () => {
      const v = d.querySelector('#lab-new').value.trim(); if (!v) return;
      const l = await api.createLabel(v);
      await api.setTaskLabels(task.id, [...mine, l.id]);
      task = await api.getTask(task.id); shell.state.labels = await api.labels();
      d.close(); render();
    };
  }

  // card-level shortcuts while dialog open
  document.addEventListener('keydown', e => {
    if (!$('#card-dialog').open || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'e' || e.key === 'E') $('#c-edit')?.click();
    if (e.key === 'd' || e.key === 'D') $('#c-done')?.click();
    if (e.key === 't' || e.key === 'T') $('#c-label')?.click();
    if (e.key === 'm' || e.key === 'M') $('#c-me')?.click();
    if (e.shiftKey && (e.key === 'P' || e.key === 'p')) $('#c-pin')?.click();
    if (e.shiftKey && (e.key === 'G' || e.key === 'g')) $('#c-gold')?.click();
  });

  return { open };
})();
