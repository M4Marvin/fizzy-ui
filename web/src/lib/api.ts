export interface User {
  id: number;
  username: string;
  name: string;
}
export interface Project {
  id: number;
  title: string;
  description: string;
}
export interface ProjectView {
  id: number;
  title: string;
  project_id: number;
  view_kind: string;
  default_bucket_id: number;
  done_bucket_id: number;
}
export interface Bucket {
  id: number;
  title: string;
  project_view_id: number;
  position: number;
  count: number;
  tasks?: Task[];
}
export interface Label {
  id: number;
  title: string;
  hex_color: string;
}
export interface Assignee {
  id: number;
  username: string;
  name: string;
}
export interface TaskAttachment {
  id: number;
  name: string;
}
export interface Task {
  id: number;
  title: string;
  description: string;
  project_id: number;
  done: boolean;
  due_date: string;
  priority: number;
  is_favorite: boolean;
  labels: Label[] | null;
  assignees: Assignee[] | null;
  attachments: TaskAttachment[] | null;
  created_by: Assignee | null;
  updated: string;
  created: string;
}
export interface TaskComment {
  id: number;
  comment: string;
  created: string;
  author: Assignee;
}
export interface Notification {
  id: number;
  title: string;
  message: string;
  read: boolean;
  created: string;
  task_id?: number;
}

const BASE = "/api/v2";
const KEY = "fizzy-ui-token";

let token = localStorage.getItem(KEY) || "";
export const getToken = () => token;

class ApiError extends Error {
  code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) {
    token = "";
    localStorage.removeItem(KEY);
    throw new ApiError("unauthorized", 401);
  }
  if (res.status === 204) return null as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.message || data?.title || `HTTP ${res.status}`, res.status);
  return data as T;
}

async function paged<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  for (;;) {
    const sep = path.includes("?") ? "&" : "?";
    const d = await call<{ items: T[]; total_pages: number }>("GET", `${path}${sep}per_page=100&page=${page}`);
    out.push(...(d.items || []));
    if (page >= (d.total_pages || 1)) return out;
    page++;
  }
}

export const api = {
  get token() {
    return token;
  },
  async login(username: string, password: string, totp?: string) {
    const payload: Record<string, string | boolean> = { username, password, long_token: true };
    if (totp) payload.totp_passcode = totp;
    const d = await call<{ token: string }>("POST", "/login", payload);
    token = d.token;
    localStorage.setItem(KEY, token);
  },
  logout() {
    token = "";
    localStorage.removeItem(KEY);
  },
  me: () => call<User>("GET", "/user"),
  projects: () => paged<Project>("/projects"),
  createProject: (title: string) => call<Project>("POST", "/projects", { title }),
  views: (pid: number) => paged<ProjectView>(`/projects/${pid}/views`),
  async kanbanView(pid: number) {
    return this.views(pid).then((vs) => vs.find((v) => v.view_kind === "kanban"));
  },
  updateView: (pid: number, vid: number, patch: object) =>
    call<ProjectView>("PATCH", `/projects/${pid}/views/${vid}`, patch),
  buckets: (pid: number, vid: number) => paged<Bucket>(`/projects/${pid}/views/${vid}/buckets`),
  bucketsWithTasks: (pid: number, vid: number) =>
    paged<Bucket>(`/projects/${pid}/views/${vid}/buckets/tasks`),
  createBucket: (pid: number, vid: number, title: string) =>
    call<Bucket>("POST", `/projects/${pid}/views/${vid}/buckets`, { title }),
  updateBucket: (pid: number, vid: number, bid: number, patch: object) =>
    call<Bucket>("PUT", `/projects/${pid}/views/${vid}/buckets/${bid}`, patch),
  deleteBucket: (pid: number, vid: number, bid: number) =>
    call<unknown>("DELETE", `/projects/${pid}/views/${vid}/buckets/${bid}`),
  placeTask: (pid: number, vid: number, bid: number, tid: number) =>
    call<unknown>("PUT", `/projects/${pid}/views/${vid}/buckets/${bid}/tasks`, { task_id: tid }),
  projectTasks: (pid: number) => paged<Task>(`/projects/${pid}/tasks?sort_by[]=updated&order_by[]=desc`),
  getTask: (tid: number) => call<Task>("GET", `/tasks/${tid}`),
  createTask: (pid: number, t: object) => call<Task>("POST", `/projects/${pid}/tasks`, t),
  updateTask: (tid: number, t: object) => call<Task>("PUT", `/tasks/${tid}`, t),
  deleteTask: (tid: number) => call<unknown>("DELETE", `/tasks/${tid}`),
  comments: (tid: number) => paged<TaskComment>(`/tasks/${tid}/comments`),
  addComment: (tid: number, text: string) =>
    call<TaskComment>("POST", `/tasks/${tid}/comments`, { comment: text }),
  labels: () => paged<Label>("/labels"),
  createLabel: (title: string) => call<Label>("POST", "/labels", { title }),
  setTaskLabels: (tid: number, ids: number[]) =>
    call<unknown>("PUT", `/tasks/${tid}/labels/bulk`, { label_ids: ids }),
  toggleAssignee: (tid: number, uid: number, assigned: boolean) =>
    assigned
      ? call<unknown>("DELETE", `/tasks/${tid}/assignees/${uid}`)
      : call<unknown>("POST", `/tasks/${tid}/assignees`, { user_id: uid }),
  subscribe: (tid: number, on: boolean) =>
    on
      ? call<unknown>("POST", `/subscriptions/task/${tid}`, {})
      : call<unknown>("DELETE", `/subscriptions/task/${tid}`),
  notifications: () => paged<Notification>("/notifications"),
  readAllNotifications: () => call<unknown>("POST", "/notifications", {}),
};
