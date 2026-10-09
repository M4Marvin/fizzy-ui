import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false },
  },
});

export const qk = {
  me: ["me"] as const,
  projects: ["projects"] as const,
  labels: ["labels"] as const,
  views: (pid: number) => ["views", pid] as const,
  buckets: (pid: number, vid: number) => ["buckets", pid, vid] as const,
  bucketTasks: (pid: number, vid: number) => ["bucketTasks", pid, vid] as const,
  projectTasks: (pid: number) => ["projectTasks", pid] as const,
  task: (tid: number) => ["task", tid] as const,
  comments: (tid: number) => ["comments", tid] as const,
  notifications: ["notifications"] as const,
};

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: api.me });
export const useProjects = () => useQuery({ queryKey: qk.projects, queryFn: api.projects });
export const useLabels = () => useQuery({ queryKey: qk.labels, queryFn: api.labels });
export const useViews = (pid: number) =>
  useQuery({ queryKey: qk.views(pid), queryFn: () => api.views(pid) });
export const useKanbanView = (pid: number) =>
  useQuery({
    queryKey: [...qk.views(pid), "kanban"],
    queryFn: () => api.kanbanView(pid),
    enabled: pid > 0,
  });
export const useBuckets = (pid: number, vid: number | undefined) =>
  useQuery({
    queryKey: qk.buckets(pid, vid ?? 0),
    queryFn: () => api.buckets(pid, vid!),
    enabled: vid !== undefined,
  });
export const useBucketTasks = (pid: number, vid: number | undefined) =>
  useQuery({
    queryKey: qk.bucketTasks(pid, vid ?? 0),
    queryFn: () => api.bucketsWithTasks(pid, vid!),
    enabled: vid !== undefined,
  });
export const useProjectTasks = (pid: number | undefined) =>
  useQuery({
    queryKey: qk.projectTasks(pid ?? 0),
    queryFn: () => api.projectTasks(pid!),
    enabled: pid !== undefined,
  });
export const useTask = (tid: number | null) =>
  useQuery({ queryKey: qk.task(tid ?? 0), queryFn: () => api.getTask(tid!), enabled: tid !== null });
export const useTaskComments = (tid: number | null) =>
  useQuery({
    queryKey: qk.comments(tid ?? 0),
    queryFn: () => api.comments(tid!),
    enabled: tid !== null,
  });
export const useNotifications = (enabled: boolean) =>
  useQuery({ queryKey: qk.notifications, queryFn: api.notifications, enabled });

function invalidateTask(qc: QueryClient, pid: number, vid?: number) {
  qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
  if (vid !== undefined) {
    qc.invalidateQueries({ queryKey: qk.bucketTasks(pid, vid) });
    qc.invalidateQueries({ queryKey: qk.buckets(pid, vid) });
  }
}

export function useUpdateTask(pid: number, vid?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tid, patch }: { tid: number; patch: object }) => api.updateTask(tid, patch),
    onSuccess: (t) => {
      qc.setQueryData(qk.task(t.id), t);
      invalidateTask(qc, pid, vid);
    },
  });
}

export function usePlaceTask(pid: number, vid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tid, bid }: { tid: number; bid: number }) => api.placeTask(pid, vid, bid, tid),
    onSuccess: () => invalidateTask(qc, pid, vid),
  });
}

export function useCreateTask(pid: number, vid?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: object) => api.createTask(pid, t),
    onSuccess: () => invalidateTask(qc, pid, vid),
  });
}

export function useDeleteTask(pid: number, vid?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tid: number) => api.deleteTask(tid),
    onSuccess: () => invalidateTask(qc, pid, vid),
  });
}

export function useAddComment(tid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.addComment(tid, text),
    onSuccess: (c) => {
      qc.setQueryData(qk.comments(tid), (old: unknown) => [...((old as typeof c[]) ?? []), c]);
    },
  });
}

export function useSetLabels(tid: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => api.setTaskLabels(tid, ids).then(() => api.getTask(tid)),
    onSuccess: (t) => qc.setQueryData(qk.task(tid), t),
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
