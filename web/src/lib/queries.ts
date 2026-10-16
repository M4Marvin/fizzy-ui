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
  notifications: ["notifications"] as const,
};

export const useMe = () => useQuery<User | null>({ queryKey: qk.me, queryFn: ({ signal }) => api.me(signal) });
export const useProjects = () => useQuery({ queryKey: qk.projects, queryFn: ({ signal }) => api.projects(signal) });
export const useLabels = () => useQuery({ queryKey: qk.labels, queryFn: ({ signal }) => api.labels(signal) });
export const useViews = (pid: number) =>
  useQuery({ queryKey: qk.views(pid), queryFn: ({ signal }) => api.views(pid, signal) });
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
export const useNotifications = (enabled: boolean) =>
  useQuery({ queryKey: qk.notifications, queryFn: ({ signal }) => api.notifications(signal), enabled });

export interface WorkspaceTask extends Task {
  project: string;
  pid: number;
}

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
    queryFn: async ({ signal }): Promise<WorkspaceTask[]> => {
      const lists = await Promise.all(
        projects.map(async (p) => {
          try {
            return (await api.projectTasks(p.id, signal)).map((t) => ({ ...t, project: p.title, pid: p.id }));
          } catch {
            return []; // one unreachable board shouldn't blank the whole view
          }
        })
      );
      return lists.flat();
    },
  });
}

function invalidateTask(qc: QueryClient, pid: number) {
  qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
  qc.invalidateQueries({ queryKey: ["bucketTasks", pid] });
  qc.invalidateQueries({ queryKey: ["buckets", pid] });
  // Views built on the shared workspace fan-out need a refresh too; inactive
  // queries are only marked stale, so this is free when no such view is open.
  qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
}

export function useUpdateTask(pid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tid, patch }: { tid: number; patch: TaskPatch }) => api.updateTask(tid, patch),
    onMutate: async ({ tid, patch }) => {
      await qc.cancelQueries({ queryKey: qk.task(tid) });
      const prev = qc.getQueryData<Task>(qk.task(tid));
      if (prev) qc.setQueryData(qk.task(tid), { ...prev, ...patch });
      return { tid, prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.task(ctx.tid), ctx.prev);
    },
    onSuccess: (t) => {
      qc.setQueryData(qk.task(t.id), t);
      invalidateTask(qc, pid);
    },
  });
}

export function usePlaceTask(pid: number, vid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tid, bid }: { tid: number; bid: number }) => api.placeTask(pid, vid, bid, tid),
    onMutate: async ({ tid, bid }) => {
      await qc.cancelQueries({ queryKey: qk.bucketTasks(pid, vid) });
      const prev = qc.getQueryData<Bucket[]>(qk.bucketTasks(pid, vid));
      if (prev) {
        let moved: Task | undefined;
        for (const b of prev) {
          moved = (b.tasks || []).find((t) => t.id === tid);
          if (moved) break;
        }
        qc.setQueryData(
          qk.bucketTasks(pid, vid),
          prev.map((b) => ({
            ...b,
            tasks:
              b.id === bid
                ? [...(b.tasks || []).filter((t) => t.id !== tid), ...(moved ? [{ ...moved, done: false }] : [])]
                : (b.tasks || []).filter((t) => t.id !== tid),
          }))
        );
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(qk.bucketTasks(pid, vid), ctx.prev);
    },
    onSettled: () => invalidateTask(qc, pid),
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
      const prev = qc.getQueryData<TaskComment[]>(qk.comments(tid));
      const optimistic: TaskComment = {
        id: -Date.now(),
        comment: text,
        created: new Date().toISOString(),
        author: { id: 0, username: "you", name: "You" },
      };
      qc.setQueryData<TaskComment[]>(qk.comments(tid), (old) => [...(old ?? []), optimistic]);
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(qk.comments(tid), ctx.prev);
    },
    onSuccess: (c) => {
      // Drop optimistic entries (negative ids) and use the server copy.
      qc.setQueryData<TaskComment[]>(qk.comments(tid), (old) => [...(old ?? []).filter((x) => x.id > 0), c]);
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
