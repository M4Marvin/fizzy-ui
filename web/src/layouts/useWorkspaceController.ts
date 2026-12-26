import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, type Bucket, type Task } from "@/lib/api";
import {
  isDoneBucketTitle,
  partitionTasks,
  qk,
  useBuckets,
  useBucketTasks,
  useKanbanView,
  useLabels,
  useMe,
  useNotifications,
  usePlaceTask,
  useProjectTasks,
  useProjects,
  useWorkspaceTasks,
  type WorkspaceTask,
} from "@/lib/queries";
import { getPins, setPins as savePins, useApp, type Pin } from "@/lib/store";
import type { BoardController, BoardFilters, Route, StageGroup, WorkspaceController } from "./types";

export interface WorkspaceControllerInternal extends WorkspaceController {
  addCardOpen: boolean;
  addCardProjectId?: number;
  addCardBucketId?: number;
  closeAddCard: () => void;
  addBoardOpen: boolean;
  closeAddBoard: () => void;
  finishAddBoard: (pid: number) => void;
}

const EMPTY_FILTERS: BoardFilters = { text: "", golden: false, mine: false, labelId: null };
const SETTINGS_KEY = "fizzy-ui-board-settings";
const STALE_CHECK_MS = 86400000;

let tempSeq = 0;
const nextTempId = () => -(1000000 + ++tempSeq);

function parseHash(): Route {
  const h = location.hash || "#/";
  const m = h.match(/^#\/board\/(\d+)/);
  if (m) return { kind: "board", pid: +m[1] };
  if (h.startsWith("#/assigned")) return { kind: "assigned" };
  if (h.startsWith("#/added")) return { kind: "added" };
  if (h.startsWith("#/golden")) return { kind: "golden" };
  return { kind: "home" };
}

function routeToHash(route: Route): string {
  switch (route.kind) {
    case "board":
      return `#/board/${route.pid}`;
    case "assigned":
      return "#/assigned";
    case "added":
      return "#/added";
    case "golden":
      return "#/golden";
    default:
      return "#/";
  }
}

/** Keep the non-index metadata attached to the workspace task array. */
function withMeta<T>(old: T[] | undefined, fn: (list: T[]) => T[]): T[] | undefined {
  if (!Array.isArray(old)) return old;
  const next = fn(old);
  const meta = old as T[] & { failedProjects?: string[] };
  if (meta.failedProjects) Object.assign(next, { failedProjects: meta.failedProjects });
  return next;
}

function patchTaskDone(qc: QueryClient, tid: number, done: boolean) {
  qc.setQueriesData<Task[]>({ queryKey: ["projectTasks"] }, (old) =>
    withMeta(old, (list) => list.map((t) => (t.id === tid ? { ...t, done } : t)))
  );
  qc.setQueriesData<WorkspaceTask[]>({ queryKey: ["workspaceTasks"] }, (old) =>
    withMeta(old, (list) => list.map((t) => (t.id === tid ? { ...t, done } : t)))
  );
  qc.setQueriesData<Bucket[]>({ queryKey: ["bucketTasks"] }, (old) =>
    old?.map((b) => ({
      ...b,
      tasks: (b.tasks || []).map((t) => (t.id === tid ? { ...t, done } : t)),
    }))
  );
  qc.setQueryData<Task>(qk.task(tid), (old) => (old ? { ...old, done } : old));
}

function invalidateTaskCaches(qc: QueryClient, pid: number, tid?: number) {
  if (pid > 0) {
    qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
    qc.invalidateQueries({ queryKey: ["bucketTasks", pid] });
    qc.invalidateQueries({ queryKey: ["buckets", pid] });
  }
  qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
  if (tid !== undefined) qc.invalidateQueries({ queryKey: qk.task(tid) });
}

function saveLastTidy(pid: number, days: number) {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const all = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, Record<string, unknown>>) : {};
    all[pid] = { ...(all[pid] ?? {}), postponeDays: all[pid]?.postponeDays ?? days, lastTidy: new Date().toISOString() };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(all));
  } catch {
    // Storage unavailable: tidy still succeeded on the server.
  }
}

export function useWorkspaceController(): WorkspaceControllerInternal {
  const qc = useQueryClient();
  const { toast, labelFilter, setLabelFilter, theme, setTheme, cardId, openCard } = useApp();

  const [route, setRoute] = useState<Route>(parseHash);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_FILTERS);
  const [pins, setPinsState] = useState<Pin[]>(getPins);
  const focusFilter = useCallback(() => {
    document.getElementById("l2-filter")?.focus();
  }, []);
  const [addCard, setAddCard] = useState<{ open: boolean; projectId?: number; bucketId?: number }>({ open: false });
  const [addBoardOpen, setAddBoardOpen] = useState(false);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next: Route) => {
    setRoute(next);
    const hash = routeToHash(next);
    if (location.hash !== hash) location.hash = hash;
  }, []);

  useEffect(() => {
    const sync = () => setPinsState(getPins());
    window.addEventListener("fizzy:pins", sync);
    window.addEventListener("fizzy:user-cleared", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("fizzy:pins", sync);
      window.removeEventListener("fizzy:user-cleared", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const pid = route.kind === "board" ? route.pid : 0;

  const meQuery = useMe();
  const projectsQuery = useProjects();
  const labelsQuery = useLabels();
  const notificationsQuery = useNotifications(!!meQuery.data);
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const workspaceQuery = useWorkspaceTasks(projects, !!meQuery.data);
  const workspaceTasks = useMemo<WorkspaceTask[]>(() => workspaceQuery.data ?? [], [workspaceQuery.data]);
  const failedProjects = useMemo(() => workspaceQuery.data?.failedProjects ?? [], [workspaceQuery.data]);
  const labels = useMemo(() => labelsQuery.data ?? [], [labelsQuery.data]);
  const notifications = useMemo(() => notificationsQuery.data ?? [], [notificationsQuery.data]);

  const kanbanQuery = useKanbanView(pid);
  const vid = kanbanQuery.data?.id;
  const bucketsQuery = useBuckets(pid, vid);
  const placedQuery = useBucketTasks(pid, vid);
  const projectTasksQuery = useProjectTasks(route.kind === "board" ? pid : undefined);
  const place = usePlaceTask(pid, vid ?? 0);

  const me = meQuery.data;
  const meId = me?.id;

  const projectsLoading = projectsQuery.isLoading;
  const projectsError = projectsQuery.isError ? projectsQuery.error : null;
  const refetchProjects = useCallback(() => {
    void projectsQuery.refetch();
  }, [projectsQuery]);

  const togglePin = useCallback(
    (task: Task) => {
      const project = projects.find((p) => p.id === task.project_id)?.title ?? `#${task.project_id}`;
      const current = getPins();
      const exists = current.some((p) => p.id === task.id);
      const next = exists
        ? current.filter((p) => p.id !== task.id)
        : [{ id: task.id, title: task.title, project, pid: task.project_id }, ...current];
      savePins(next);
      toast(exists ? "Unpinned" : "Pinned");
    },
    [projects, toast]
  );

  const onAddCard = useCallback(
    (opts?: { projectId?: number; bucketId?: number }) => {
      setAddCard({
        open: true,
        projectId: opts?.projectId ?? (route.kind === "board" ? route.pid : undefined),
        bucketId: opts?.bucketId,
      });
    },
    [route]
  );
  const onAddBoard = useCallback(() => setAddBoardOpen(true), []);
  const closeAddCard = useCallback(() => setAddCard({ open: false }), []);
  const closeAddBoard = useCallback(() => setAddBoardOpen(false), []);
  const finishAddBoard = useCallback(
    (nextPid: number) => {
      setAddBoardOpen(false);
      navigate({ kind: "board", pid: nextPid });
    },
    [navigate]
  );

  const closeCard = useCallback(() => openCard(null), [openCard]);
  const onLogout = useCallback(() => {
    void api
      .logout()
      .catch(() => {})
      .finally(() => window.dispatchEvent(new Event("fizzy:unauthorized")));
  }, []);

  // H6: switching board resets filters (including the shared tag filter) cleanly.
  useEffect(() => {
    setFilters(EMPTY_FILTERS);
    setLabelFilter(null);
  }, [pid, setLabelFilter]);

  // Tag chosen from the global J-menu applies to the open board.
  useEffect(() => {
    setFilters((f) => (f.labelId === labelFilter ? f : { ...f, labelId: labelFilter }));
  }, [labelFilter]);

  const filtersActive = !!(filters.text.trim() || filters.golden || filters.mine || filters.labelId !== null);

  const stagesData = useMemo(() => {
    const buckets = bucketsQuery.data ?? [];
    const placed = placedQuery.data ?? [];
    const allTasks = projectTasksQuery.data ?? [];
    const doneBucketId = kanbanQuery.data?.done_bucket_id;
    const isDoneBucket = (b: Bucket) => isDoneBucketTitle(b.title) || b.id === doneBucketId;
    const notNow = buckets.find((b) => /not now/i.test(b.title));
    const maybe = buckets.find((b) => /maybe/i.test(b.title));
    const rest = buckets.filter((b) => b !== notNow && b !== maybe && !isDoneBucket(b));
    const doneBucketIds = new Set<number>();
    for (const b of [...buckets, ...placed]) {
      if (isDoneBucket(b)) doneBucketIds.add(b.id);
    }
    const maybeId = maybe?.id ?? -1;

    const sortCards = (list: Task[]) =>
      [...list].sort((a, b) => {
        if (!!a.is_favorite !== !!b.is_favorite) return a.is_favorite ? -1 : 1;
        return +new Date(b.updated) - +new Date(a.updated);
      });

    const build = (match: (t: Task) => boolean): StageGroup[] => {
      // Single partition: every task lands in exactly one stage.
      const { done: doneTasks, openByBucket, orphanOpen } = partitionTasks(allTasks, placed, doneBucketIds);
      const openTasks = (bid: number) =>
        sortCards((openByBucket.get(bid) ?? []).filter(match));

      // H4: orphan open tasks are open (never done styled) and live in Maybe?.
      const maybeTasks = sortCards(
        [...(openByBucket.get(maybeId) ?? []), ...orphanOpen].filter(match)
      );

      const stages: StageGroup[] = [];
      if (notNow) {
        stages.push({
          id: `bucket:${notNow.id}`,
          bucketId: notNow.id,
          title: notNow.title,
          kind: "not-now",
          tasks: openTasks(notNow.id),
        });
      }
      if (maybe) {
        stages.push({
          id: `bucket:${maybe.id}`,
          bucketId: maybe.id,
          title: maybe.title,
          kind: "maybe",
          tasks: maybeTasks,
        });
      } else if (maybeTasks.length > 0) {
        stages.push({
          id: "maybe-synthetic",
          bucketId: null,
          title: "Maybe?",
          kind: "maybe",
          tasks: maybeTasks,
          isSynthetic: true,
        });
      }
      rest.forEach((b) => {
        stages.push({
          id: `bucket:${b.id}`,
          bucketId: b.id,
          title: b.title,
          kind: "stage",
          tasks: openTasks(b.id),
        });
      });

      // H5: filters apply to Done as well.
      stages.push({
        id: "done",
        bucketId: null,
        title: "Done",
        kind: "done",
        tasks: sortCards(doneTasks.filter(match)).map((t) => ({ ...t, done: true })),
      });
      return stages;
    };

    const q = filters.text.trim().toLowerCase();
    const match = (t: Task) => {
      if (filters.golden && !t.is_favorite) return false;
      if (filters.mine && !(t.assignees || []).some((a) => a.id === meId)) return false;
      if (filters.labelId !== null && !(t.labels || []).some((l) => l.id === filters.labelId)) return false;
      if (q && !(`${t.title || ""} ${t.description || ""}`.toLowerCase().includes(q))) return false;
      return true;
    };

    return { stages: build(match), allStagesUnfiltered: build(() => true) };
  }, [
    bucketsQuery.data,
    placedQuery.data,
    projectTasksQuery.data,
    kanbanQuery.data?.done_bucket_id,
    filters,
    meId,
  ]);

  const { stages, allStagesUnfiltered } = stagesData;
  const totalMatching = useMemo(() => {
    const ids = new Set<number>();
    for (const stage of stages) for (const t of stage.tasks) ids.add(t.id);
    return ids.size;
  }, [stages]);

  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS);
    setLabelFilter(null);
  }, [setLabelFilter]);

  function applyDone(task: Task, done: boolean, announce: boolean) {
    patchTaskDone(qc, task.id, done);
    api.updateTask(task.id, { done }).then(
      () => invalidateTaskCaches(qc, task.project_id, task.id),
      (err: unknown) => {
        patchTaskDone(qc, task.id, !done);
        toast(err instanceof Error ? err.message : "Could not update card", "error");
      }
    );
    if (announce) {
      toast(done ? "Marked done" : "Reopened", {
        action: { label: "Undo", onClick: () => applyDone(task, !done, false) },
      });
    }
  }

  const onToggleDone = useCallback(
    (task: Task) => {
      applyDone(task, !task.done, true);
    },
    // applyDone is a render-scoped function over stable qc/toast
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, toast]
  );

  const onPlaceTask = useCallback(
    async (tid: number, bucketId: number, task?: Task) => {
      if (!vid) return;
      const target =
        (bucketsQuery.data ?? []).find((b) => b.id === bucketId) ??
        qc.getQueryData<Bucket[]>(qk.bucketTasks(pid, vid))?.find((b) => b.id === bucketId);
      try {
        await place.mutateAsync({
          tid,
          bid: bucketId,
          targetTitle: target?.title ?? "",
          task,
          from: { pid, vid },
        });
        toast("Moved");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Move failed", "error");
      }
    },
    [bucketsQuery.data, pid, place, qc, toast, vid]
  );

  const onMoveToDone = useCallback(
    (task: Task) => {
      if (!vid) return;
      const buckets = bucketsQuery.data ?? [];
      const doneBucket =
        buckets.find((b) => isDoneBucketTitle(b.title)) ??
        buckets.find((b) => b.id === kanbanQuery.data?.done_bucket_id);
      if (!doneBucket) return;
      void place
        .mutateAsync({
          tid: task.id,
          bid: doneBucket.id,
          targetTitle: doneBucket.title,
          task,
          from: { pid, vid },
        })
        .then(() => toast("Moved"))
        .catch((err: unknown) => toast(err instanceof Error ? err.message : "Move failed", "error"));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bucketsQuery.data, kanbanQuery.data?.done_bucket_id, pid, place, toast, vid]
  );

  const onCreateStage = useCallback(
    async (title: string) => {
      if (!vid) return;
      try {
        await api.createBucket(pid, vid, title.trim() || "New stage");
        qc.invalidateQueries({ queryKey: qk.buckets(pid, vid) });
        qc.invalidateQueries({ queryKey: qk.bucketTasks(pid, vid) });
        toast("Stage added");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Could not add stage", "error");
      }
    },
    [pid, qc, toast, vid]
  );

  const onDeleteStage = useCallback(
    async (bucketId: number) => {
      if (!vid) return;
      try {
        await api.deleteBucket(pid, vid, bucketId);
        qc.invalidateQueries({ queryKey: qk.buckets(pid, vid) });
        qc.invalidateQueries({ queryKey: qk.bucketTasks(pid, vid) });
        qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
        qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
        toast("Stage deleted");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Could not delete stage", "error");
      }
    },
    [pid, qc, toast, vid]
  );

  const onTidyStale = useCallback(
    async (days: number) => {
      if (!vid) return;
      const cutoff = Date.now() - days * STALE_CHECK_MS;
      const stale = (projectTasksQuery.data ?? []).filter((t) => {
        if (t.done) return false;
        const updated = new Date(t.updated).getTime();
        return updated > 0 && updated < cutoff;
      });
      if (stale.length === 0) {
        toast("Nothing stale to tidy");
        return;
      }
      try {
        const buckets = await api.buckets(pid, vid);
        const notNow = buckets.find((b) => /not now/i.test(b.title)) ?? (await api.createBucket(pid, vid, "Not Now"));
        const results = await Promise.allSettled(stale.map((t) => api.placeTask(pid, vid, notNow.id, t.id)));
        const failed = results.filter((r) => r.status === "rejected").length;
        saveLastTidy(pid, days);
        invalidateTaskCaches(qc, pid);
        if (failed > 0) toast(`${failed} of ${stale.length} cards failed to move`, "error");
        else toast(`Moved ${stale.length} card(s) to Not Now`);
      } catch (err) {
        toast(err instanceof Error ? err.message : "Tidy failed", "error");
      }
    },
    [pid, projectTasksQuery.data, qc, toast, vid]
  );

  const onQuickCreateCard = useCallback(
    async (projectId: number, title: string, bucketId?: number) => {
      const text = title.trim();
      if (!text) return;
      const tempId = nextTempId();
      const now = new Date().toISOString();
      const projectTitle = projects.find((p) => p.id === projectId)?.title ?? `#${projectId}`;
      const optimistic: Task = {
        id: tempId,
        title: text,
        description: "",
        project_id: projectId,
        done: false,
        due_date: "",
        priority: 0,
        is_favorite: false,
        labels: null,
        assignees: null,
        attachments: null,
        created_by: me ? { id: me.id, username: me.username, name: me.name } : null,
        updated: now,
        created: now,
      };

      const insertTemp = () => {
        qc.setQueryData<Task[]>(qk.projectTasks(projectId), (old) => [...(old ?? []), optimistic]);
        for (const q of qc.getQueryCache().findAll({ queryKey: ["workspaceTasks"] })) {
          const ids = String(q.queryKey[1] ?? "").split(",");
          if (!ids.includes(String(projectId))) continue;
          qc.setQueryData<WorkspaceTask[]>(q.queryKey, (old) =>
            withMeta(old, (list) => [{ ...optimistic, project: projectTitle, pid: projectId }, ...list])
          );
        }
        if (bucketId !== undefined && projectId === pid && vid !== undefined) {
          qc.setQueryData<Bucket[]>(qk.bucketTasks(pid, vid), (old) =>
            old?.map((b) => (b.id === bucketId ? { ...b, tasks: [...(b.tasks || []), optimistic] } : b))
          );
        }
      };
      const removeTemp = () => {
        qc.setQueryData<Task[]>(qk.projectTasks(projectId), (old) => (old ?? []).filter((t) => t.id !== tempId));
        qc.setQueriesData<WorkspaceTask[]>({ queryKey: ["workspaceTasks"] }, (old) =>
          withMeta(old, (list) => list.filter((t) => t.id !== tempId))
        );
        qc.setQueriesData<Bucket[]>({ queryKey: ["bucketTasks"] }, (old) =>
          old?.map((b) => ({ ...b, tasks: (b.tasks || []).filter((t) => t.id !== tempId) }))
        );
      };
      const replaceTemp = (real: Task) => {
        qc.setQueryData<Task[]>(qk.projectTasks(projectId), (old) =>
          (old ?? []).map((t) => (t.id === tempId ? real : t))
        );
        qc.setQueriesData<WorkspaceTask[]>({ queryKey: ["workspaceTasks"] }, (old) =>
          withMeta(old, (list) =>
            list.map((t) =>
              t.id === tempId ? ({ ...real, project: t.project, pid: t.pid } as WorkspaceTask) : t
            )
          )
        );
        qc.setQueriesData<Bucket[]>({ queryKey: ["bucketTasks"] }, (old) =>
          old?.map((b) => ({
            ...b,
            tasks: (b.tasks || []).map((t) => (t.id === tempId ? real : t)),
          }))
        );
      };

      insertTemp();
      try {
        const real = await api.createTask(projectId, { title: text, description: "" });
        replaceTemp(real);
        if (bucketId !== undefined) {
          try {
            const view = await api.kanbanView(projectId);
            if (!view) throw new Error("no kanban view");
            await api.placeTask(projectId, view.id, bucketId, real.id);
          } catch (err) {
            toast(
              `Card created, but it could not be moved to the chosen list: ${err instanceof Error ? err.message : "unknown error"}`,
              "error"
            );
          }
        }
        toast("Card added");
        invalidateTaskCaches(qc, projectId, real.id);
      } catch (err) {
        removeTemp();
        toast(err instanceof Error ? err.message : "Could not add card", "error");
      }
    },
    [me, pid, projects, qc, toast, vid]
  );

  const boardProject = route.kind === "board" ? projects.find((p) => p.id === route.pid) : undefined;
  const boardLoading =
    projectsLoading ||
    (route.kind === "board" &&
      (kanbanQuery.isLoading || (vid !== undefined && (bucketsQuery.isLoading || placedQuery.isLoading))));
  const boardError =
    route.kind === "board" &&
    (kanbanQuery.isError ||
      bucketsQuery.isError ||
      placedQuery.isError ||
      (kanbanQuery.isFetched && !kanbanQuery.data));
  const refetchBoard = useCallback(() => {
    if (route.kind !== "board") return;
    void projectsQuery.refetch();
    void kanbanQuery.refetch();
    void bucketsQuery.refetch();
    void placedQuery.refetch();
    void projectTasksQuery.refetch();
  }, [bucketsQuery, kanbanQuery, placedQuery, projectTasksQuery, projectsQuery, route.kind]);

  const board: BoardController | null =
    route.kind === "board"
      ? {
          project: boardProject,
          isLoading: boardLoading,
          isError: boardError,
          refetch: refetchBoard,
          stages,
          allStagesUnfiltered,
          filters,
          setFilters,
          clearFilters,
          hasActiveFilters: filtersActive,
          totalMatching,
          onPlaceTask,
          onToggleDone,
          onMoveToDone,
          onCreateStage,
          onDeleteStage,
          onTidyStale,
        }
      : null;

  // H7: one modifier-safe global shortcut handler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "escape") {
        if (cardId !== null) {
          e.preventDefault();
          closeCard();
        } else if (addCard.open) {
          e.preventDefault();
          closeAddCard();
        } else if (addBoardOpen) {
          e.preventDefault();
          closeAddBoard();
        } else if (searchOpen) {
          e.preventDefault();
          setSearchOpen(false);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      if (document.querySelector('[role="dialog"], [data-modal]')) return;
      switch (key) {
        case "c":
          e.preventDefault();
          onAddCard();
          break;
        case "b":
          e.preventDefault();
          onAddBoard();
          break;
        case "f":
          e.preventDefault();
          focusFilter();
          break;
        case "/":
        case "k":
          e.preventDefault();
          setSearchOpen(true);
          break;
        case "1":
          e.preventDefault();
          navigate({ kind: "home" });
          break;
        case "2":
          e.preventDefault();
          navigate({ kind: "assigned" });
          break;
        case "3":
          e.preventDefault();
          navigate({ kind: "golden" });
          break;
        case "4":
          e.preventDefault();
          navigate({ kind: "added" });
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    addBoardOpen,
    addCard.open,
    cardId,
    closeAddCard,
    closeAddBoard,
    closeCard,
    focusFilter,
    navigate,
    onAddBoard,
    onAddCard,
    searchOpen,
  ]);

  // document.title follows the active route.
  useEffect(() => {
    let title = "Slat";
    if (route.kind === "board") {
      const project = projects.find((p) => p.id === route.pid);
      title = project ? `${project.title} — Slat` : "Board — Slat";
    } else if (route.kind === "assigned") title = "Assigned — Slat";
    else if (route.kind === "added") title = "Added — Slat";
    else if (route.kind === "golden") title = "Golden — Slat";
    document.title = title;
  }, [route, projects]);

  // M7: surface partial project failures once per distinct set.
  const failedKey = failedProjects.join("|");
  const shownFailed = useRef("");
  useEffect(() => {
    if (!failedKey) {
      shownFailed.current = "";
      return;
    }
    if (shownFailed.current === failedKey) return;
    shownFailed.current = failedKey;
    toast(`Could not load: ${failedProjects.join(", ")}. Counts are incomplete.`, "error");
  }, [failedKey, failedProjects, toast]);

  const controller: WorkspaceControllerInternal = {
    route,
    navigate,
    projects,
    projectsLoading,
    projectsError,
    refetchProjects,
    me,
    labels,
    notifications,
    workspaceTasks,
    failedProjects,
    pins,
    togglePin,
    theme,
    setTheme,
    activeCardId: cardId,
    openCard,
    closeCard,
    onAddCard,
    onQuickCreateCard,
    onAddBoard,
    onLogout,
    searchQuery,
    setSearchQuery,
    searchOpen,
    setSearchOpen,
    focusFilter,
    board,
    addCardOpen: addCard.open,
    addCardProjectId: addCard.projectId,
    addCardBucketId: addCard.bucketId,
    closeAddCard,
    addBoardOpen,
    closeAddBoard,
    finishAddBoard,
  };

  return controller;
}
