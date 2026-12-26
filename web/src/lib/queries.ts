import { useMemo } from "react";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type Bucket, type Project, type Task, type TaskComment, type TaskPatch, type User } from "@/lib/api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // `call` has already renewed an expired access token and retried once;
      // a 401/403 that gets here is final (and a 401 has signed the user out).
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.code === 401 || error.code === 403)) return false;
        return failureCount < 1;
      },
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

export const qk = {
  me: ["me"] as const,
  projects: ["projects"] as const,
  labels: ["labels"] as const,
  views: (pid: number) => ["views", pid] as const,
  kanbanView: (pid: number) => ["kanbanView", pid] as const,
  buckets: (pid: number, vid: number) => ["buckets", pid, vid] as const,
  bucketTasks: (pid: number, vid: number) => ["bucketTasks", pid, vid] as const,
  projectTasks: (pid: number) => ["projectTasks", pid] as const,
  task: (tid: number) => ["task", tid] as const,
  comments: (tid: number) => ["comments", tid] as const,
  taskSubscription: (tid: number) => ["taskSubscription", tid] as const,
  notifications: ["notifications"] as const,
};

/** Done/archived columns are hidden from the open board zones. */
export function isDoneBucketTitle(title: string): boolean {
  return /^\s*(done|completed|archived|read|closed)\s*$/i.test(title || "");
}

/** Canonical task state for moving a card into a bucket with title `targetTitle`. */
export function placementStateFor(
  task: Pick<Task, "done" | "project_id">,
  targetTitle: string,
  targetPid: number
): Pick<TaskPatch, "done" | "project_id"> {
  const done = isDoneBucketTitle(targetTitle);
  return task.project_id === targetPid ? { done } : { done, project_id: targetPid };
}

export interface TaskPartition<T extends Pick<Task, "id" | "done"> = Task> {
  done: T[];
  openByBucket: Map<number, T[]>;
  orphanOpen: T[];
}

/**
 * Single partition invariant: every task belongs to exactly ONE stage.
 * Done tasks (or tasks placed in a done bucket) go only to `done`; every
 * other task goes to its bucket, or `orphanOpen` (rendered in Maybe?).
 */
export function partitionTasks<T extends Pick<Task, "id" | "done">>(
  allTasks: T[],
  placed: { id: number; tasks?: T[] | null }[],
  doneBucketIds: Set<number>
): TaskPartition<T> {
  const done: T[] = [];
  const openByBucket = new Map<number, T[]>();
  const orphanOpen: T[] = [];
  const seen = new Set<number>();
  for (const b of placed) {
    const doneBucket = doneBucketIds.has(b.id);
    for (const t of b.tasks || []) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      if (t.done || doneBucket) done.push(t);
      else openByBucket.set(b.id, [...(openByBucket.get(b.id) ?? []), t]);
    }
  }
  for (const t of allTasks) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (t.done) done.push(t);
    else orphanOpen.push(t);
  }
  return { done, openByBucket, orphanOpen };
}


/**
 * Monotonic temp ids for optimistic rows. Negative and never reused, so rapid
 * comments/edits cannot collide the way Date.now() does within one millisecond.
 */
let tempSeq = 0;
const nextTempId = () => -(++tempSeq);

/** Last started mutation per cache key, so an older response cannot win. */
const versions = new Map<string, number>();
function nextVersion(key: string): number {
  const v = (versions.get(key) ?? 0) + 1;
  versions.set(key, v);
  return v;
}
const isCurrent = (key: string, seq: number) => versions.get(key) === seq;

export const useMe = () => useQuery<User | null>({ queryKey: qk.me, queryFn: ({ signal }) => api.me(signal) });
export const useProjects = () => useQuery({ queryKey: qk.projects, queryFn: ({ signal }) => api.projects(signal) });
export const useLabels = () => useQuery({ queryKey: qk.labels, queryFn: ({ signal }) => api.labels(signal) });
export const useKanbanView = (pid: number) =>
  useQuery({
    queryKey: qk.kanbanView(pid),
    queryFn: ({ signal }) => api.kanbanView(pid, signal),
    enabled: pid > 0,
    staleTime: 5 * 60_000,
  });
export const useBuckets = (pid: number, vid: number | undefined) =>
  useQuery({
    queryKey: qk.buckets(pid, vid ?? 0),
    queryFn: ({ signal }) => api.buckets(pid, vid!, signal),
    enabled: vid !== undefined,
  });
export const useBucketTasks = (pid: number, vid: number | undefined) =>
  useQuery({
    queryKey: qk.bucketTasks(pid, vid ?? 0),
    queryFn: ({ signal }) => api.bucketsWithTasks(pid, vid!, signal),
    enabled: vid !== undefined,
  });
export const useProjectTasks = (pid: number | undefined) =>
  useQuery({
    queryKey: qk.projectTasks(pid ?? 0),
    queryFn: ({ signal }) => api.projectTasks(pid!, signal),
    enabled: pid !== undefined,
  });
export const useTask = (tid: number | null) =>
  useQuery({ queryKey: qk.task(tid ?? 0), queryFn: ({ signal }) => api.getTask(tid!, signal), enabled: tid !== null });
export const useTaskComments = (tid: number | null) =>
  useQuery({
    queryKey: qk.comments(tid ?? 0),
    queryFn: ({ signal }) => api.comments(tid!, signal),
    enabled: tid !== null,
  });
export const useTaskSubscription = (tid: number | null) =>
  useQuery({
    queryKey: qk.taskSubscription(tid ?? 0),
    queryFn: () => api.getTaskSubscription(tid!),
    enabled: tid !== null,
    retry: false,
  });
export const useNotifications = (enabled: boolean) =>
  useQuery({ queryKey: qk.notifications, queryFn: ({ signal }) => api.notifications(signal), enabled });

export interface WorkspaceTask extends Task {
  project: string;
  pid: number;
}

/** Still an array of tasks; `failedProjects` reports boards that could not load. */
export type WorkspaceTasks = WorkspaceTask[] & { failedProjects: string[] };

/**
 * One shared per-project fan-out for Home, Golden, Added, Assigned and search.
 * Callers derive their slice with `select`-style useMemo on `data`.
 */
export function useWorkspaceTasks(projects: Project[], enabled = true) {
  const ids = useMemo(() => projects.map((p) => p.id).join(","), [projects]);
  return useQuery({
    queryKey: ["workspaceTasks", ids],
    enabled: enabled && projects.length > 0,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<WorkspaceTasks> => {
      const failedProjects: string[] = [];
      const lists = await Promise.all(
        projects.map(async (p) => {
          try {
            return (await api.projectTasks(p.id, signal)).map((t) => ({ ...t, project: p.title, pid: p.id }));
          } catch (err) {
            // One unreachable board shouldn't blank the whole view, but the
            // caller must be able to tell that its numbers are incomplete.
            if (signal.aborted) throw err;
            failedProjects.push(p.title || `#${p.id}`);
            return [];
          }
        })
      );
      return Object.assign(lists.flat(), { failedProjects });
    },
  });
}

function invalidateTask(qc: QueryClient, pid: number, tid?: number) {
  qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
  qc.invalidateQueries({ queryKey: ["bucketTasks", pid] });
  qc.invalidateQueries({ queryKey: ["buckets", pid] });
  // Views built on the shared workspace fan-out need a refresh too; inactive
  // queries are only marked stale, so this is free when no such view is open.
  qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
  if (tid !== undefined) qc.invalidateQueries({ queryKey: qk.task(tid) });
}

/** A deleted card must vanish from every list, bucket, workspace view and detail. */
export function invalidateAllTasks(qc: QueryClient, tid?: number) {
  if (tid !== undefined) {
    qc.removeQueries({ queryKey: qk.task(tid) });
    qc.invalidateQueries({ queryKey: qk.comments(tid) });
  }
  qc.invalidateQueries({ queryKey: ["projectTasks"] });
  qc.invalidateQueries({ queryKey: ["bucketTasks"] });
  qc.invalidateQueries({ queryKey: ["buckets"] });
  qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
  qc.invalidateQueries({ queryKey: ["task"] });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tid: number) => api.deleteTask(tid),
    onSuccess: (_res, tid) => invalidateAllTasks(qc, tid),
  });
}

export function useUpdateTask(pid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tid, patch }: { tid: number; patch: TaskPatch }) => api.updateTask(tid, patch),
    onMutate: async ({ tid, patch }) => {
      await qc.cancelQueries({ queryKey: qk.task(tid) });
      const key = `task:${tid}`;
      const seq = nextVersion(key);
      const prev = qc.getQueryData<Task>(qk.task(tid));
      const { due_date, ...fields } = patch;
      qc.setQueryData<Task>(qk.task(tid), (old) =>
        // A null due date clears it; the API models "none" as an empty string.
        old ? { ...old, ...fields, due_date: due_date === null ? "" : (due_date ?? old.due_date) } : old
      );
      return { tid, prev, seq, key };
    },
    onError: (_err, _vars, ctx) => {
      // A newer edit owns the cache now; rolling back would undo it.
      if (!ctx || !isCurrent(ctx.key, ctx.seq)) return;
      if (ctx.prev) qc.setQueryData(qk.task(ctx.tid), ctx.prev);
    },
    onSuccess: (t, _vars, ctx) => {
      // Only the newest in-flight edit may write the server copy.
      if (!ctx || isCurrent(ctx.key, ctx.seq)) qc.setQueryData(qk.task(t.id), t);
      invalidateTask(qc, pid, t.id);
    },
  });
}

/** Find a card in any cached list so an orphan (Maybe?) drag can be shown at once. */
function findCachedTask(qc: QueryClient, tid: number): Task | undefined {
  for (const [, data] of qc.getQueriesData<unknown>({ queryKey: ["projectTasks"] })) {
    if (Array.isArray(data)) {
      const hit = (data as Task[]).find((t) => t.id === tid);
      if (hit) return hit;
    }
  }
  for (const [, data] of qc.getQueriesData<unknown>({ queryKey: ["workspaceTasks"] })) {
    if (Array.isArray(data)) {
      const hit = (data as Task[]).find((t) => t.id === tid);
      if (hit) return hit;
    }
  }
  return qc.getQueryData<Task>(qk.task(tid));
}

export interface PlaceTaskVars {
  tid: number;
  bid: number;
  /** Destination bucket title; decides `done` (Done-like title => done). */
  targetTitle: string;
  /** Task being dragged, for cards that are not in the bucket list yet. */
  task?: Task;
  /** Source board/column when the move crosses boards. */
  from?: { pid: number; vid?: number };
  /** Target board/view when moving to another board (defaults to this hook's). */
  targetPid?: number;
  targetVid?: number;
}

interface TaskCacheSnapshot {
  tid: number;
  bucketTasks: [readonly unknown[], Bucket[] | undefined][];
  projectTasks: [readonly unknown[], Task[] | undefined][];
  workspaceTasks: [readonly unknown[], WorkspaceTask[] | undefined][];
  task: Task | undefined;
}

function snapshotTaskCaches(qc: QueryClient, tid: number): TaskCacheSnapshot {
  return {
    tid,
    bucketTasks: qc.getQueriesData<Bucket[]>({ queryKey: ["bucketTasks"] }),
    projectTasks: qc.getQueriesData<Task[]>({ queryKey: ["projectTasks"] }),
    workspaceTasks: qc.getQueriesData<WorkspaceTask[]>({ queryKey: ["workspaceTasks"] }),
    task: qc.getQueryData<Task>(qk.task(tid)),
  };
}

function restoreTaskCaches(qc: QueryClient, snap: TaskCacheSnapshot) {
  for (const [key, data] of snap.bucketTasks) qc.setQueryData(key, data);
  for (const [key, data] of snap.projectTasks) qc.setQueryData(key, data);
  for (const [key, data] of snap.workspaceTasks) qc.setQueryData(key, data);
  if (snap.task !== undefined) qc.setQueryData(qk.task(snap.tid), snap.task);
}

/**
 * Canonical placement mutation: moving `tid` into `bid` with `targetTitle`
 * always synchronizes `done` (and `project_id` across boards) with the
 * destination bucket, updates every cache optimistically, and invalidates
 * source + target on settle.
 */
export function usePlaceTask(pid: number, vid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: PlaceTaskVars) => {
      const destPid = vars.targetPid ?? pid;
      const destVid = vars.targetVid ?? vid;
      const nextDone = isDoneBucketTitle(vars.targetTitle);
      const current = vars.task ?? findCachedTask(qc, vars.tid);
      const sourcePid = vars.from?.pid ?? current?.project_id ?? destPid;
      const patch: TaskPatch = {};
      if (!current || current.done !== nextDone) patch.done = nextDone;
      if (sourcePid !== destPid) patch.project_id = destPid;
      if (Object.keys(patch).length > 0) await api.updateTask(vars.tid, patch);
      await api.placeTask(destPid, destVid, vars.bid, vars.tid);
      return { destPid, destVid, sourcePid, nextDone };
    },
    onMutate: async (vars: PlaceTaskVars) => {
      const { tid, bid, task } = vars;
      const destPid = vars.targetPid ?? pid;
      const destVid = vars.targetVid ?? vid;
      const destKey = qk.bucketTasks(destPid, destVid);
      await Promise.all([
        qc.cancelQueries({ queryKey: ["bucketTasks"] }),
        qc.cancelQueries({ queryKey: ["projectTasks"] }),
        qc.cancelQueries({ queryKey: ["workspaceTasks"] }),
        qc.cancelQueries({ queryKey: qk.task(tid) }),
      ]);
      const seqKey = `place:${tid}`;
      const seq = nextVersion(seqKey);
      const snap = snapshotTaskCaches(qc, tid);
      const nextDone = isDoneBucketTitle(vars.targetTitle);
      const current = task ?? findCachedTask(qc, tid);
      const sourcePid = vars.from?.pid ?? current?.project_id ?? destPid;
      const incoming: Task | undefined = current
        ? { ...current, done: nextDone, project_id: destPid }
        : undefined;

      // Buckets: remove from every column, then append to the destination.
      qc.setQueriesData<Bucket[]>({ queryKey: ["bucketTasks"] }, (old) =>
        old?.map((b) => ({ ...b, tasks: (b.tasks || []).filter((t) => t.id !== tid) }))
      );
      if (incoming && qc.getQueryData<Bucket[]>(destKey)) {
        qc.setQueryData<Bucket[]>(destKey, (old) =>
          (old ?? []).map((b) =>
            b.id === bid ? { ...b, tasks: [...(b.tasks || []), incoming] } : b
          )
        );
      }

      // Project task lists: move across boards, or update the same board.
      for (const [key, data] of qc.getQueriesData<Task[]>({ queryKey: ["projectTasks"] })) {
        if (!Array.isArray(data)) continue;
        const cachePid = Number(key[1]);
        if (cachePid === destPid) {
          const has = data.some((t) => t.id === tid);
          const next = has
            ? data.map((t) => (t.id === tid && incoming ? incoming : t))
            : incoming
              ? [...data, incoming]
              : data;
          qc.setQueryData(key, next);
        } else if (cachePid === sourcePid) {
          qc.setQueryData(key, data.filter((t) => t.id !== tid));
        }
      }

      // Workspace fan-out: same card, new state/board.
      qc.setQueriesData<WorkspaceTask[]>({ queryKey: ["workspaceTasks"] }, (old) => {
        if (!Array.isArray(old)) return old;
        const next = old.map((t) =>
          t.id === tid && incoming
            ? ({ ...incoming, project: t.project, pid: destPid } as WorkspaceTask)
            : t
        );
        const meta = old as WorkspaceTask[] & { failedProjects?: string[] };
        if (meta.failedProjects) Object.assign(next, { failedProjects: meta.failedProjects });
        return next;
      });

      qc.setQueryData<Task>(qk.task(tid), (old) =>
        old ? { ...old, done: nextDone, project_id: destPid } : old
      );

      return { tid, destPid, destVid, sourcePid, seq, seqKey, snap };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx || !isCurrent(ctx.seqKey, ctx.seq)) return;
      restoreTaskCaches(qc, ctx.snap);
    },
    onSettled: (data, _err, vars) => {
      const destPid = data?.destPid ?? vars.targetPid ?? pid;
      const sourcePid = data?.sourcePid ?? vars.from?.pid ?? vars.task?.project_id ?? destPid;
      invalidateTask(qc, destPid, vars.tid);
      if (sourcePid !== destPid) invalidateTask(qc, sourcePid, vars.tid);
    },
  });
}

export function useCreateTask(pid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: { title: string; description?: string }) => api.createTask(pid, t),
    onSuccess: () => invalidateTask(qc, pid),
  });
}

export function useAddComment(tid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.addComment(tid, text),
    onMutate: async (text) => {
      await qc.cancelQueries({ queryKey: qk.comments(tid) });
      const tempId = nextTempId();
      const optimistic: TaskComment = {
        id: tempId,
        comment: text,
        created: new Date().toISOString(),
        author: { id: 0, username: "you", name: "You" },
      };
      qc.setQueryData<TaskComment[]>(qk.comments(tid), (old) => [...(old ?? []), optimistic]);
      return { tempId };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      // Remove only this optimistic row: later comments may already be pending.
      qc.setQueryData<TaskComment[]>(qk.comments(tid), (old) => (old ?? []).filter((x) => x.id !== ctx.tempId));
    },
    onSuccess: (c) => {
      // Replace the oldest pending optimistic row with the server copy, so
      // rapid comments keep their order and none are dropped.
      qc.setQueryData<TaskComment[]>(qk.comments(tid), (old) => {
        const list = [...(old ?? [])];
        const pending = list.findIndex((x) => x.id < 0);
        if (pending === -1) return [...list, c];
        list.splice(pending, 1, c);
        return list;
      });
    },
  });
}

export function useSetLabels(tid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => api.setTaskLabels(tid, ids).then(() => api.getTask(tid)),
    onSuccess: (t) => {
      qc.setQueryData(qk.task(tid), t);
      invalidateTask(qc, t.project_id);
    },
  });
}

export function useBucketMutations(pid: number, vid: number) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.buckets(pid, vid) });
    qc.invalidateQueries({ queryKey: qk.bucketTasks(pid, vid) });
  };
  return {
    create: useMutation({ mutationFn: (title: string) => api.createBucket(pid, vid, title), onSuccess: invalidate }),
    update: useMutation({
      mutationFn: ({ bid, patch }: { bid: number; patch: object }) => api.updateBucket(pid, vid, bid, patch),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (bid: number) => api.deleteBucket(pid, vid, bid), onSuccess: invalidate }),
  };
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => api.createProject(title),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.projects }),
  });
}

export function useReadAllNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.readAllNotifications,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}
