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

/** localStorage can throw when storage is blocked or full (quota). */
export function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function safeRemoveItem(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable: there is nothing to remove.
  }
}

let token = safeGetItem(KEY) || "";

/** Bumped on every successful login so logout can tell a new login from a refresh. */
let loginGeneration = 0;

export class ApiError extends Error {
  code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

/**
 * Drop the token, unless a newer login now owns it. Everything that clears the
 * session passes the generation it observed, so a slow logout or refresh from
 * the previous session can never sign out a session that started after it.
 */
function clearToken(generation = loginGeneration): boolean {
  if (generation !== loginGeneration) return false;
  token = "";
  safeRemoveItem(KEY);
  return true;
}

const AUTH_CHANNEL = "fizzy-auth";
let authChannel: BroadcastChannel | null = null;
function channel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!authChannel) {
    try {
      authChannel = new BroadcastChannel(AUTH_CHANNEL);
    } catch {
      return null;
    }
  }
  return authChannel;
}
/** Sign-out was decided here; tell the other tabs so none keeps the old session. */
function broadcastLogout() {
  try {
    channel()?.postMessage({ type: "logout" });
  } catch {
    // BroadcastChannel closed or unsupported; the storage event still covers it.
  }
}
function signedOutElsewhere() {
  token = "";
  safeRemoveItem(KEY);
  window.dispatchEvent(new Event("fizzy:unauthorized"));
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY && !e.newValue && e.oldValue) signedOutElsewhere();
  });
  const ch = channel();
  if (ch) {
    ch.onmessage = (e: MessageEvent<{ type?: string }>) => {
      if (e.data?.type === "logout") signedOutElsewhere();
    };
  }
}

/**
 * The v2 API issues short-lived access JWTs (service.jwtttlshort, 10 min by
 * default) and keeps the actual session in an HttpOnly refresh cookie scoped
 * to /user/token/refresh. Without exchanging that cookie the app would bounce
 * the user to the login screen every few minutes. Renew the access token on a
 * 401 and retry the request once. Single-flight: concurrent 401s share one
 * refresh, and the server rotates the cookie on every refresh, so parallel
 * refresh calls would race each other. The lock also serializes refreshes
 * across tabs: two tabs rotating the same cookie would make the loser 401 and
 * sign the user out.
 */
/**
 * "auth" means the server rejected the session (401/403) and the user is out.
 * "transient" covers 5xx, network failure and offline: the token is still good,
 * so keep it and let the caller retry instead of logging the user out.
 */
type RefreshResult = "ok" | "auth" | "transient";

let refreshInFlight: Promise<RefreshResult> | null = null;
function refreshAccessToken(): Promise<RefreshResult> {
  if (!refreshInFlight) {
    const refresh = async (): Promise<RefreshResult> => {
      const generation = loginGeneration;
      let res: Response;
      try {
        res = await fetch(BASE + "/user/token/refresh", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
        });
      } catch {
        return "transient";
      }
      if (res.status === 401 || res.status === 403) return "auth";
      if (!res.ok) return "transient";
      const d = (await res.json().catch(() => null)) as { token?: unknown } | null;
      if (!d || typeof d.token !== "string" || !d.token) return "transient";
      // A fresh login during the refresh keeps its own token.
      if (loginGeneration !== generation) return "ok";
      token = d.token;
      safeSetItem(KEY, token);
      return "ok";
    };
    refreshInFlight = (navigator.locks ? navigator.locks.request("fizzy-token-refresh", refresh) : refresh())
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, retried = false): Promise<T> {
  const hadToken = !!token;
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
    // An expired access token is the normal case here; only an auth rejection
    // from the refresh means the session is actually over.
    if (!retried && hadToken && path !== "/login" && path !== "/user/token/refresh") {
      const refreshed = await refreshAccessToken();
      if (refreshed === "ok") return call<T>(method, path, body, signal, true);
      // Offline, 5xx or a malformed refresh reply: keep the token and surface a
      // retryable error so React Query can try again when the server is back.
      if (refreshed === "transient") throw new ApiError("Server unavailable", 503);
    }
    const generation = loginGeneration;
    if (clearToken(generation)) {
      // Only a cleared live token should sign the other tabs out; an anonymous
      // 401 must not bounce a logout event back and forth between tabs.
      if (hadToken) broadcastLogout();
      window.dispatchEvent(new Event("fizzy:unauthorized"));
    }
    throw new ApiError("unauthorized", 401);
  }
  if (res.status === 204) return null as T;
  const text = await res.text();
  // v2 errors carry the human-readable reason in `detail` (the legacy API used
  // `message`); `title` is only a generic label like "Forbidden".
  let data: { message?: string; title?: string; detail?: string } | null = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) throw new ApiError(data?.detail || data?.message || data?.title || `HTTP ${res.status}`, res.status);
  if (text && data === null) throw new ApiError("Malformed response", 502);
  return data as T;
}

/** Hard cap so a bad `total_pages` cannot loop forever. */
const MAX_PAGES = 50;

async function paged<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  for (;;) {
    const sep = path.includes("?") ? "&" : "?";
    const d = await call<{ items?: unknown; total_pages?: unknown }>(
      "GET",
      `${path}${sep}per_page=100&page=${page}`,
      undefined,
      signal
    );
    if (!d || !Array.isArray(d.items)) throw new ApiError("Malformed list response", 502);
    out.push(...(d.items as T[]));
    const totalPages = typeof d.total_pages === "number" && Number.isFinite(d.total_pages) ? d.total_pages : page;
    if (page >= totalPages || page >= MAX_PAGES) return out;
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
    const d = await call<{ token?: unknown }>("POST", "/login", payload);
    if (!d || typeof d.token !== "string" || !d.token) throw new ApiError("Malformed login response", 502);
    loginGeneration++;
    token = d.token;
    safeSetItem(KEY, token);
    // A new session starts with none of the previous user's local UI state.
    window.dispatchEvent(new Event("fizzy:login"));
  },
  /**
   * Sign out for real: destroy the server-side session (which also clears the
   * HttpOnly refresh cookie) before dropping the local token. Falls back to a
   * purely local sign-out when the request cannot be made.
   */
  async logout() {
    const generation = loginGeneration;
    if (token) {
      try {
        await call<unknown>("POST", "/logout", {});
      } catch {
        // Offline or already invalid: the local sign-out still stands.
      }
    }
    // A refresh may have replaced the token while the request was in flight —
    // that is still this session and must be cleared. Only a fresh login wins.
    if (clearToken(generation)) broadcastLogout();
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
  /** Current watch state; older Vikunja builds have no read endpoint -> false. */
  async getTaskSubscription(tid: number): Promise<boolean> {
    try {
      const d = await call<unknown>("GET", `/subscriptions/task/${tid}`);
      if (typeof d === "boolean") return d;
      if (d && typeof d === "object") {
        const o = d as { subscribed?: unknown; type?: unknown };
        if (typeof o.subscribed === "boolean") return o.subscribed;
        // Vikunja subscription types: 0 = unsubscribed.
        if (typeof o.type === "number") return o.type !== 0;
      }
      return false;
    } catch (err) {
      if (err instanceof ApiError && (err.code === 404 || err.code === 405)) return false;
      throw err;
    }
  },
  setTaskSubscription: (tid: number, on: boolean) =>
    on
      ? call<unknown>("POST", `/subscriptions/task/${tid}`, {})
      : call<unknown>("DELETE", `/subscriptions/task/${tid}`),
  notifications: (signal?: AbortSignal) => paged<Notification>("/notifications", signal),
  readAllNotifications: () => call<unknown>("POST", "/notifications", {}),
};
