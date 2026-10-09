/* Vikunja v2 API client. Token in localStorage. */
const api = (() => {
  const BASE = '/api/v2';
  const key = 'fizzy-ui-token';
  let token = localStorage.getItem(key) || '';

  async function call(method, path, body) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) { token = ''; localStorage.removeItem(key); throw Object.assign(new Error('unauthorized'), { code: 401 }); }
    if (res.status === 304) return { notModified: true };
    if (res.status === 204) return null;
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error((data && (data.message || data.title)) || ('HTTP ' + res.status));
    return data;
  }
  async function paged(path) {
    const out = []; let page = 1;
    for (;;) {
      const sep = path.includes('?') ? '&' : '?';
      const d = await call('GET', `${path}${sep}per_page=100&page=${page}`);
      out.push(...(d.items || []));
      if (page >= (d.total_pages || 1)) return out;
      page++;
    }
  }
  return {
    get token() { return token; },
    async login(username, password, totp) {
      const payload = { username, password };
      if (totp) payload.totp_passcode = totp;
      const d = await call('POST', '/login', payload);
      token = d.token; localStorage.setItem(key, token);
      return d;
    },
    logout() { token = ''; localStorage.removeItem(key); },
    me() { return call('GET', '/user'); },
    projects() { return paged('/projects'); },
    createProject(title) { return call('POST', '/projects', { title }); },
    views(pid) { return paged(`/projects/${pid}/views`); },
    kanbanView(pid) { return this.views(pid).then(vs => vs.find(v => v.view_kind === 'kanban')); },
    updateView(pid, vid, patch) { return call('PATCH', `/projects/${pid}/views/${vid}`, patch); },
    buckets(pid, vid) { return paged(`/projects/${pid}/views/${vid}/buckets`); },
    bucketsWithTasks(pid, vid) { return paged(`/projects/${pid}/views/${vid}/buckets/tasks`); },
    createBucket(pid, vid, title) { return call('POST', `/projects/${pid}/views/${vid}/buckets`, { title }); },
    updateBucket(pid, vid, bid, patch) { return call('PUT', `/projects/${pid}/views/${vid}/buckets/${bid}`, patch); },
    deleteBucket(pid, vid, bid) { return call('DELETE', `/projects/${pid}/views/${vid}/buckets/${bid}`); },
    placeTask(pid, vid, bid, tid) { return call('PUT', `/projects/${pid}/views/${vid}/buckets/${bid}/tasks`, { task_id: tid }); },
    projectTasks(pid) { return paged(`/projects/${pid}/tasks?sort_by[]=updated&order_by[]=desc`); },
    getTask(tid) { return call('GET', `/tasks/${tid}`); },
    createTask(pid, t) { return call('POST', `/projects/${pid}/tasks`, t); },
    updateTask(tid, t) { return call('PUT', `/tasks/${tid}`, t); },
    deleteTask(tid) { return call('DELETE', `/tasks/${tid}`); },
    comments(tid) { return paged(`/tasks/${tid}/comments`); },
    addComment(tid, text) { return call('POST', `/tasks/${tid}/comments`, { comment: text }); },
    labels() { return paged('/labels'); },
    createLabel(title, color) { return call('POST', '/labels', { title, hex_color: color || '' }); },
    setTaskLabels(tid, ids) { return call('PUT', `/tasks/${tid}/labels/bulk`, { label_ids: ids }); },
    toggleAssignee(tid, uid, assigned) {
      return assigned
        ? call('DELETE', `/tasks/${tid}/assignees/${uid}`)
        : call('POST', `/tasks/${tid}/assignees`, { user_id: uid });
    },
    subscribe(tid, on) {
      return on
        ? call('POST', `/subscriptions/task/${tid}`, {})
        : call('DELETE', `/subscriptions/task/${tid}`);
    },
    notifications() { return paged('/notifications'); },
    readAllNotifications() { return call('POST', '/notifications', {}); },
  };
})();
