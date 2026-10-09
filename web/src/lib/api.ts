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

/** Fields the UI is allowed to patch on a task. */
export type TaskPatch = Partial<
  Pick<Task, "title" | "description" | "done" | "is_favorite" | "priority" | "project_id">
> & { due_date?: string | null };

const BASE = "/api/v2";
const KEY = "fizzy-ui-token";

let token = localStorage.getItem(KEY) || "";
export const getToken = () => token;

export class ApiError extends Error {
  code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (res.status === 401) {
    token = "";
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event("fizzy:unauthorized"));
    throw new ApiError("unauthorized", 401);
  }
  if (res.status === 204) return null as T;
  const text = await res.text();
  let data: { message?: string; title?: string } | null = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) throw new ApiError(data?.message || data?.title || `HTTP ${res.status}`, res.status);
  return data as T;
}

async function paged<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  for (;;) {
    const sep = path.includes("?") ? "&" : "?";
    const d = await call<{ items: T[]; total_pages: number }>("GET", `${path}${sep}per_page=100&page=${page}`, undefined, signal);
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
  me: (signal?: AbortSignal) => call<User>("GET", "/user", undefined, signal),
  projects: (signal?: AbortSignal) => paged<Project>("/projects", signal),
  createProject: (title: string) => call<Project>("POST", "/projects", { title }),
  views: (pid: number, signal?: AbortSignal) => paged<ProjectView>(`/projects/${pid}/views`, signal),
  async kanbanView(pid: number, signal?: AbortSignal) {
    return this.views(pid, signal).then((vs) => vs.find((v) => v.view_kind === "kanban"));
  },
  updateView: (pid: number, vid: number, patch: Partial<Pick<ProjectView, "default_bucket_id" | "done_bucket_id">>) =>
    call<ProjectView>("PATCH", `/projects/${pid}/views/${vid}`, patch),
  buckets: (pid: number, vid: number, signal?: AbortSignal) => paged<Bucket>(`/projects/${pid}/views/${vid}/buckets`, signal),
  bucketsWithTasks: (pid: number, vid: number, signal?: AbortSignal) =>
    paged<Bucket>(`/projects/${pid}/views/${vid}/buckets/tasks`, signal),
  createBucket: (pid: number, vid: number, title: string) =>
    call<Bucket>("POST", `/projects/${pid}/views/${vid}/buckets`, { title }),
  updateBucket: (pid: number, vid: number, bid: number, patch: object) =>
    call<Bucket>("PUT", `/projects/${pid}/views/${vid}/buckets/${bid}`, patch),
  deleteBucket: (pid: number, vid: number, bid: number) =>
    call<unknown>("DELETE", `/projects/${pid}/views/${vid}/buckets/${bid}`),
  placeTask: (pid: number, vid: number, bid: number, tid: number) =>
    call<unknown>("PUT", `/projects/${pid}/views/${vid}/buckets/${bid}/tasks`, { task_id: tid }),
  projectTasks: (pid: number, signal?: AbortSignal) =>
    paged<Task>(`/projects/${pid}/tasks?sort_by[]=updated&order_by[]=desc`, signal),
  getTask: (tid: number, signal?: AbortSignal) => call<Task>("GET", `/tasks/${tid}`, undefined, signal),
  createTask: (pid: number, t: { title: string; description?: string }) => call<Task>("POST", `/projects/${pid}/tasks`, t),
  updateTask: (tid: number, t: TaskPatch) => call<Task>("PUT", `/tasks/${tid}`, t),
  deleteTask: (tid: number) => call<unknown>("DELETE", `/tasks/${tid}`),
  comments: (tid: number, signal?: AbortSignal) => paged<TaskComment>(`/tasks/${tid}/comments`, signal),
  addComment: (tid: number, text: string) =>
    call<TaskComment>("POST", `/tasks/${tid}/comments`, { comment: text }),
  labels: (signal?: AbortSignal) => paged<Label>("/labels", signal),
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
  notifications: (signal?: AbortSignal) => paged<Notification>("/notifications", signal),
  readAllNotifications: () => call<unknown>("POST", "/notifications", {}),
};
