import { useMemo, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  FolderKanban,
  Inbox,
  LayoutGrid,
  List,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Sun,
  Tag,
  TriangleAlert,
  User,
} from "lucide-react";
import { SlatBadge } from "@/components/BrandLogo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Project, Task } from "@/lib/api";
import { initials, parseSteps } from "@/lib/format";
import { PALETTE } from "@/lib/palette";
import { useUpdateTask, type WorkspaceTask } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { BoardController, BoardFilters, Route, StageGroup, WorkspaceController } from "./types";

const EMPTY_FILTERS: BoardFilters = { text: "", golden: false, mine: false, labelId: null };

const secondaryButton =
  "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-line bg-surface-1 px-3 text-sm font-semibold text-ink-1 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";

const primaryButton =
  "pressable inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-sm font-semibold text-accent-ink shadow-[0_1px_12px_rgba(94,106,210,0.35)] transition-colors hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-50";

const THEMES = [
  { id: "dark", label: "Dark", Icon: Moon },
  { id: "light", label: "Light", Icon: Sun },
  { id: "system", label: "System", Icon: Monitor },
] as const;

function matchesFilters(task: Task, filters: BoardFilters, meId: number | undefined): boolean {
  const q = filters.text.trim().toLowerCase();
  if (q && !`${task.title || ""} ${task.description || ""}`.toLowerCase().includes(q)) return false;
  if (filters.golden && !task.is_favorite) return false;
  if (filters.mine && !(meId !== undefined && (task.assignees ?? []).some((a) => a.id === meId))) return false;
  if (filters.labelId !== null && !(task.labels ?? []).some((l) => l.id === filters.labelId)) return false;
  return true;
}

function dueBadge(due: string): { label: string; className: string } | null {
  if (!due || due.startsWith("0001")) return null;
  const date = new Date(due);
  if (!date.getTime()) return null;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(date) - startOfDay(new Date())) / 86400000);
  const label = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (days < 0) return { label: `Overdue · ${label}`, className: "border-danger/25 bg-danger/10 text-danger" };
  if (days === 0) return { label: "Today", className: "border-gold/30 bg-gold/10 text-gold" };
  if (days === 1) return { label: "Tomorrow", className: "border-gold/30 bg-gold/10 text-gold" };
  return { label, className: "border-line bg-surface-1 text-ink-muted" };
}

function boardColor(projectId: number): string {
  return PALETTE[projectId % PALETTE.length];
}

function routeTitle(route: Route, ctrl: WorkspaceController): string {
  switch (route.kind) {
    case "board":
      return (
        ctrl.projects.find((p) => p.id === route.pid)?.title ??
        ctrl.board?.project?.title ??
        `Board #${route.pid}`
      );
    case "assigned":
      return "Assigned";
    case "added":
      return "Added";
    case "golden":
      return "Golden";
    default:
      return "Overview";
  }
}

function routeTasks(ctrl: WorkspaceController, route: Route): WorkspaceTask[] {
  const meId = ctrl.me?.id;
  switch (route.kind) {
    case "assigned":
      return meId === undefined
        ? []
        : ctrl.workspaceTasks.filter((t) => (t.assignees ?? []).some((a) => a.id === meId));
    case "added":
      return meId === undefined ? [] : ctrl.workspaceTasks.filter((t) => t.created_by?.id === meId);
    case "golden":
      return ctrl.workspaceTasks.filter((t) => t.is_favorite);
    default:
      return ctrl.workspaceTasks;
  }
}

function stageDotClass(kind: StageGroup["kind"]): string {
  if (kind === "done") return "bg-ok";
  if (kind === "maybe") return "bg-gold";
  if (kind === "not-now") return "bg-line-strong";
  return "bg-accent";
}

function StageDot({ kind }: { kind: StageGroup["kind"] }) {
  if (kind === "done") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-ok/15 text-ok">
        <Check className="size-3" aria-hidden="true" />
      </span>
    );
  }
  if (kind === "not-now") {
    return <span className="size-2.5 shrink-0 rounded-full border border-dashed border-line-strong" aria-hidden="true" />;
  }
  return (
    <span className="flex size-3 shrink-0 items-center justify-center" aria-hidden="true">
      <span
        className={cn(
          "size-2.5 rounded-full",
          stageDotClass(kind),
          kind === "stage" && "animate-pulse"
        )}
      />
    </span>
  );
}

function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-14 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface-2 text-ink-2">
        {icon}
      </span>
      <h2 className="text-base font-semibold tracking-tight text-ink-1">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-ink-2">{body}</p>
      {children && <div className="mt-1 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

function ErrorState({
  title,
  message,
  onRetry,
  children,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  children?: ReactNode;
}) {
  return (
    <div role="alert" className="flex min-h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface-2 text-danger">
        <TriangleAlert className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-lg font-semibold tracking-tight text-ink-1">{title}</h2>
      <p className="max-w-md text-sm leading-relaxed text-ink-2">{message}</p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={onRetry} className={secondaryButton}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Retry
        </button>
        {children}
      </div>
    </div>
  );
}

function WorkspaceSkeleton() {
  return (
    <div role="status" aria-label="Loading workspace" className="flex min-h-0 flex-1 overflow-hidden">
      <div className="hidden w-[228px] shrink-0 animate-pulse flex-col gap-2.5 border-r border-line bg-surface-1 p-3 md:flex">
        <span className="h-8 rounded-md bg-surface-2" />
        <span className="h-9 rounded-lg bg-surface-2" />
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} className="h-7 rounded-md bg-surface-2" />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 animate-pulse flex-col gap-3 overflow-hidden p-4 sm:p-5">
        <span className="h-10 w-full max-w-md rounded-md bg-surface-2" />
        <div className="flex min-h-0 gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <span key={i} className="h-64 flex-1 rounded-xl bg-surface-2" />
          ))}
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function SearchPalette({ ctrl }: { ctrl: WorkspaceController }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const query = ctrl.searchQuery.trim().toLowerCase();
  const hits = useMemo(() => {
    const sorted = [...ctrl.workspaceTasks].sort((a, b) => +new Date(b.updated) - +new Date(a.updated));
    if (!query) return sorted.slice(0, 8);
    return sorted
      .filter((t) => `${t.title || ""} ${t.description || ""} ${t.project || ""}`.toLowerCase().includes(query))
      .slice(0, 20);
  }, [ctrl.workspaceTasks, query]);

  const active = hits.length === 0 ? -1 : Math.min(activeIndex, hits.length - 1);

  const choose = (task: WorkspaceTask) => {
    ctrl.setSearchOpen(false);
    ctrl.openCard(task.id);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      ctrl.setSearchOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (hits.length > 0) setActiveIndex((i) => Math.min(Math.max(i, 0) + 1, hits.length - 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, Math.min(i, hits.length - 1) - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const hit = hits[active];
      if (hit) choose(hit);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) ctrl.setSearchOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search cards"
        onKeyDown={onKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-surface-1 shadow-2xl"
      >
        <div className="relative border-b border-line">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            autoFocus
            value={ctrl.searchQuery}
            onChange={(e) => {
              ctrl.setSearchQuery(e.target.value);
              setActiveIndex(0);
            }}
            aria-label="Search cards"
            placeholder="Search cards…"
            className="h-12 w-full border-0 bg-surface-1 pl-10 pr-4 text-base text-ink-1 placeholder:text-ink-muted focus:outline-none"
          />
        </div>
        <div className="max-h-[50dvh] overflow-y-auto" role="listbox" aria-label="Search results">
          {hits.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-muted">
              {query ? `No cards match “${ctrl.searchQuery}”.` : "No cards yet."}
            </p>
          ) : (
            hits.map((task, i) => (
              <button
                key={task.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => choose(task)}
                className={cn(
                  "flex w-full cursor-pointer flex-col gap-0.5 px-4 py-2.5 text-left transition-colors",
                  i === active ? "bg-surface-3" : "bg-transparent hover:bg-surface-2"
                )}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-ink-1">
                  {task.is_favorite && (
                    <Star className="size-3.5 shrink-0 fill-current text-gold" aria-hidden="true" />
                  )}
                  <span className="truncate">{task.title || "Untitled card"}</span>
                  {task.done && <Check className="ml-auto size-3.5 shrink-0 text-ok" aria-hidden="true" />}
                </span>
                <span className="flex items-center gap-2 text-[11px] text-ink-muted">
                  <span className="truncate">{task.project}</span>
                  {task.done && <span>Done</span>}
                </span>
              </button>
            ))
          )}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-ink-muted">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}

interface SidebarCounts {
  open: number;
  assigned: number;
  golden: number;
  added: number;
}

function SidebarContent({
  ctrl,
  route,
  collapsed,
  counts,
  onNavigate,
  onToggleCollapse,
}: {
  ctrl: WorkspaceController;
  route: Route;
  collapsed: boolean;
  counts: SidebarCounts;
  onNavigate?: () => void;
  onToggleCollapse?: () => void;
}) {
  const views = [
    { kind: "home" as const, label: "Overview", Icon: LayoutGrid, count: counts.open },
    { kind: "assigned" as const, label: "Assigned", Icon: User, count: counts.assigned },
    { kind: "golden" as const, label: "Golden", Icon: Star, count: counts.golden },
    { kind: "added" as const, label: "Added", Icon: Inbox, count: counts.added },
  ];

  const go = (next: Route) => {
    ctrl.navigate(next);
    onNavigate?.();
  };

  const goBoard = (pid: number) => {
    go({ kind: "board", pid });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn("flex h-14 shrink-0 items-center gap-2 border-b border-line px-3", collapsed && "justify-center px-0")}>
        <SlatBadge />
        {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-ink-1">Slat</span>}
        {!collapsed && onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            className="ml-auto inline-flex size-7 cursor-pointer items-center justify-center rounded-md bg-surface-2 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink-1"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {collapsed && onToggleCollapse && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md bg-surface-2 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink-1"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className={cn("px-2.5 pb-1 pt-2.5", collapsed && "flex justify-center px-0")}>
        <button
          type="button"
          onClick={() => {
            ctrl.setSearchOpen(true);
            onNavigate?.();
          }}
          aria-label="Search cards"
          title="Search cards"
          className={cn(
            "flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 text-left text-[13px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1",
            collapsed && "w-9 justify-center px-0"
          )}
        >
          <Search className="size-3.5 shrink-0" aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="flex-1 truncate">Search</span>
              <kbd>⌘K</kbd>
              <kbd>/</kbd>
            </>
          )}
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2" aria-label="Workspace views">
        <ul className="space-y-0.5">
          {views.map(({ kind, label, Icon, count }) => {
            const active = route.kind === kind;
            return (
              <li key={kind}>
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  title={label}
                  onClick={() => go({ kind })}
                  className={cn(
                    "relative flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] font-medium transition-colors",
                    active
                      ? "bg-surface-3 text-ink-1"
                      : "bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink-1",
                    collapsed && "justify-center px-0"
                  )}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  {!collapsed && (
                    <>
                      <span className="flex-1 truncate">{label}</span>
                      <span className="text-[11px] tabular-nums text-ink-muted">{count}</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className={cn("mt-4 flex items-center justify-between px-2 pb-1", collapsed && "justify-center px-0")}>
          {!collapsed && (
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Boards
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              ctrl.onAddBoard();
              onNavigate?.();
            }}
            aria-label="New board"
            title="New board"
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded bg-transparent text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink-1"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
        <ul className="space-y-0.5">
          {ctrl.projects.map((project) => {
            const active = route.kind === "board" && route.pid === project.id;
            return (
              <li key={project.id}>
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-label={project.title}
                  title={project.title}
                  onClick={() => goBoard(project.id)}
                  className={cn(
                    "relative flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] font-medium transition-colors",
                    active
                      ? "bg-surface-3 text-ink-1"
                      : "bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink-1",
                    collapsed && "justify-center px-0"
                  )}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-[3px]"
                    style={{ backgroundColor: boardColor(project.id) }}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{project.title}</span>}
                </button>
              </li>
            );
          })}
        </ul>

        {!collapsed && (
          <div className="mt-4 flex items-center px-2 pb-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Pinned
            </span>
          </div>
        )}
        {ctrl.pins.length === 0 ? (
          !collapsed && <p className="px-2 py-1 text-[11px] leading-relaxed text-ink-muted">Pin cards to keep them here.</p>
        ) : (
          <ul className={cn("space-y-0.5", collapsed && "mt-3")}>
            {ctrl.pins.slice(0, 8).map((pin) => (
              <li key={pin.id}>
                <button
                  type="button"
                  onClick={() => {
                    ctrl.openCard(pin.id);
                    onNavigate?.();
                  }}
                  aria-label={pin.title}
                  title={pin.title}
                  className={cn(
                    "flex h-8 w-full cursor-pointer items-center gap-2 rounded-md bg-transparent px-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink-1",
                    collapsed && "justify-center px-0"
                  )}
                >
                  <Pin className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                  {!collapsed && (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{pin.title || "Untitled card"}</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <div className={cn("shrink-0 border-t border-line p-2.5", collapsed && "flex flex-col items-center gap-2 px-0")}>
        {!collapsed && (
          <div
            role="group"
            aria-label="Theme"
            className="mb-2 grid grid-cols-3 gap-0.5 rounded-lg border border-line bg-surface-1 p-0.5"
          >
            {THEMES.map(({ id, label, Icon }) => {
              const active = ctrl.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => ctrl.setTheme(id)}
                  className={cn(
                    "flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md text-[11px] font-medium transition-colors",
                    active
                      ? "bg-surface-3 text-ink-1"
                      : "bg-surface-1 text-ink-2 hover:bg-surface-2 hover:text-ink-1"
                  )}
                >
                  <Icon className="size-3" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        )}
        <div className={cn("flex items-center gap-2", collapsed && "flex-col")}>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold text-ink-1 ring-1 ring-line">
            {initials(ctrl.me?.name || ctrl.me?.username || "")}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 truncate text-xs text-ink-2">
              {ctrl.me?.name || ctrl.me?.username || "Account"}
            </span>
          )}
          <button
            type="button"
            onClick={ctrl.onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md bg-transparent text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink-1"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function BoardSwitcher({ ctrl, route }: { ctrl: WorkspaceController; route: Route }) {
  const label = routeTitle(route, ctrl);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Switch board or view. Current: ${label}`}
          className="flex h-9 min-w-0 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2 text-left transition-colors hover:bg-surface-3"
        >
          {route.kind === "board" ? (
            <FolderKanban className="size-3.5 shrink-0 text-ink-2" aria-hidden="true" />
          ) : (
            <LayoutGrid className="size-3.5 shrink-0 text-ink-2" aria-hidden="true" />
          )}
          <span className="max-w-[38vw] truncate text-[13px] font-medium text-ink-1">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 border-line bg-surface-1 text-ink-1">
        <DropdownMenuLabel className="text-ink-muted">Views</DropdownMenuLabel>
        {(["home", "assigned", "golden", "added"] as const).map((kind) => {
          const viewLabel =
            kind === "home" ? "Overview" : kind === "assigned" ? "Assigned" : kind === "golden" ? "Golden" : "Added";
          return (
            <DropdownMenuItem
              key={kind}
              onSelect={() => ctrl.navigate({ kind })}
              className="text-ink-1 focus:bg-surface-2"
            >
              {kind === "assigned" ? (
                <User className="size-4" aria-hidden="true" />
              ) : kind === "golden" ? (
                <Star className="size-4" aria-hidden="true" />
              ) : kind === "added" ? (
                <Plus className="size-4" aria-hidden="true" />
              ) : (
                <Inbox className="size-4" aria-hidden="true" />
              )}
              {viewLabel}
              {route.kind === kind && <Check className="ml-auto size-4" aria-hidden="true" />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator className="bg-line" />
        <DropdownMenuLabel className="text-ink-muted">Boards</DropdownMenuLabel>
        {ctrl.projects.map((project) => {
          const active = route.kind === "board" && route.pid === project.id;
          return (
            <DropdownMenuItem
              key={project.id}
              onSelect={() => ctrl.navigate({ kind: "board", pid: project.id })}
              className={cn("text-ink-1 focus:bg-surface-2", active && "font-semibold")}
            >
              <FolderKanban className="size-4" aria-hidden="true" />
              <span className="truncate">{project.title}</span>
              {active && <Check className="ml-auto size-4 shrink-0" aria-hidden="true" />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator className="bg-line" />
        <DropdownMenuItem onSelect={() => ctrl.onAddBoard()} className="text-ink-1 focus:bg-surface-2">
          <Plus className="size-4" aria-hidden="true" />
          New board…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function KanbanCardBody({
  task,
  stage,
  board,
  ctrl,
  overlay,
}: {
  task: Task;
  stage: StageGroup;
  board: BoardController;
  ctrl: WorkspaceController;
  overlay?: boolean;
}) {
  const rowDone = task.done && stage.kind !== "maybe";
  const title = task.title || "Untitled card";
  const isPinned = ctrl.pins.some((p) => p.id === task.id);
  const tags = task.labels ?? [];
  const steps = parseSteps(task.description);
  const stepsDone = steps.filter((s) => s.done).length;
  const due = dueBadge(task.due_date);
  const assignees = task.assignees ?? [];
  const hasMeta = tags.length > 0 || steps.length > 0 || due !== null || assignees.length > 0;

  return (
    <article
      className={cn(
        "group relative flex w-full flex-col gap-2 rounded-lg border border-line bg-surface-2 p-3.5 kanban-card transition-[border-color,transform,box-shadow] duration-150 active:scale-[0.99] hover-fine:-translate-y-[1px] hover-fine:border-line-strong",
        task.is_favorite && "border-l-2 border-l-[color:var(--gold)]",
        overlay && "pointer-events-none border-accent shadow-2xl"
      )}
    >
      {task.is_favorite && (
        <span
          className="pointer-events-none absolute inset-0 rounded-lg bg-gold/[0.04]"
          aria-hidden="true"
        />
      )}
      <div className="relative flex items-center gap-1.5">
        <span className="font-mono text-[11px] tabular-nums text-ink-muted">#{task.id}</span>
        {task.is_favorite && (
          <span title="Golden" className="inline-flex">
            <Star className="size-3.5 fill-current text-gold" aria-hidden="true" />
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            aria-label={rowDone ? `Reopen task: ${title}` : `Mark task done: ${title}`}
            aria-pressed={rowDone}
            onClick={(e) => {
              e.stopPropagation();
              board.onToggleDone(task);
            }}
            className={cn(
              "inline-flex size-5 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              rowDone
                ? "border-ok bg-ok text-white"
                : "border-line-strong bg-surface-1 text-ink-muted hover:border-ok hover:text-ok"
            )}
          >
            {rowDone ? (
              <Check className="size-3" aria-hidden="true" />
            ) : (
              <Circle className="size-3" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label={isPinned ? `Unpin card: ${title}` : `Pin card: ${title}`}
            aria-pressed={isPinned}
            onClick={(e) => {
              e.stopPropagation();
              ctrl.togglePin(task);
            }}
            className={cn(
              "inline-flex size-5 cursor-pointer items-center justify-center rounded-md border border-line bg-surface-1 transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              isPinned
                ? "text-gold opacity-100"
                : "text-ink-muted opacity-0 group-hover:opacity-100 max-sm:opacity-100"
            )}
          >
            <Pin className="size-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      <button
        type="button"
        id={overlay ? undefined : `l2-card-${task.id}`}
        onClick={() => ctrl.openCard(task.id)}
        className="relative block w-full cursor-pointer bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span
          className={cn(
            "block break-words text-[14px] font-medium leading-snug",
            rowDone ? "text-ink-2" : "text-ink-1"
          )}
        >
          {title}
        </span>
      </button>

      {hasMeta && (
        <div className="relative flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {tags.slice(0, 3).map((label) => (
            <span
              key={label.id}
              className="inline-flex max-w-full items-center gap-1 rounded border border-line bg-surface-1/80 px-1.5 py-0.5 text-[11px] font-medium text-ink-2"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-accent"
                style={{ backgroundColor: label.hex_color || undefined }}
                aria-hidden="true"
              />
              <span className="max-w-[7rem] truncate">{label.title}</span>
            </span>
          ))}
          {tags.length > 3 && (
            <span className="rounded border border-line bg-surface-1/80 px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
              +{tags.length - 3}
            </span>
          )}
          {steps.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-ink-muted">
              <span className="block h-0.5 w-10 overflow-hidden rounded-full bg-surface-1">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${Math.round((stepsDone / steps.length) * 100)}%` }}
                />
              </span>
              {stepsDone}/{steps.length}
            </span>
          )}
          {due && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium",
                due.className
              )}
            >
              <Calendar className="size-3" aria-hidden="true" />
              {due.label}
            </span>
          )}
          {assignees.length > 0 && (
            <span className="ml-auto flex items-center -space-x-1">
              {assignees.slice(0, 3).map((a) => (
                <span
                  key={a.id}
                  title={a.name || a.username}
                  className="flex size-5 items-center justify-center rounded-full border border-line bg-accent/15 text-[9px] font-semibold text-ink-1"
                >
                  {initials(a.name || a.username)}
                </span>
              ))}
              {assignees.length > 3 && (
                <span className="flex size-5 items-center justify-center rounded-full border border-line bg-surface-1 text-[9px] font-semibold text-ink-muted">
                  +{assignees.length - 3}
                </span>
              )}
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function DraggableKanbanCard({
  task,
  stage,
  board,
  ctrl,
}: {
  task: Task;
  stage: StageGroup;
  board: BoardController;
  ctrl: WorkspaceController;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `card:${task.id}`,
    data: { task, stageId: stage.id, stage },
  });
  const style = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : "transform 150ms var(--ease-out)",
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      role={undefined}
      className={cn("touch-manipulation", isDragging && "z-10 opacity-40")}
    >
      <KanbanCardBody task={task} stage={stage} board={board} ctrl={ctrl} />
    </div>
  );
}

function KanbanColumn({
  stage,
  board,
  ctrl,
  projectId,
}: {
  stage: StageGroup;
  board: BoardController;
  ctrl: WorkspaceController;
  projectId: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage:${stage.id}`, data: { stageId: stage.id } });
  const [collapsed, setCollapsed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const isCollapsible = stage.kind === "not-now" || stage.kind === "done";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await ctrl.onQuickCreateCard(projectId, text, stage.bucketId ?? undefined);
      setTitle("");
    } finally {
      setBusy(false);
    }
  };

  const openAdd = () => {
    setCollapsed(false);
    setAdding(true);
  };

  return (
    <section
      ref={setNodeRef}
      id={`kanban-col-${stage.id}`}
      aria-labelledby={`l2-group-${stage.id}`}
      className={cn(
        "flex max-h-full w-[84vw] shrink-0 snap-center flex-col rounded-xl border bg-surface-1/80 transition-colors sm:w-[316px]",
        isOver ? "border-accent ring-1 ring-accent/30" : "border-line"
      )}
    >
      <div className="flex shrink-0 items-center gap-2 px-3.5 py-3">
        <StageDot kind={stage.kind} />
        <h2
          id={`l2-group-${stage.id}`}
          className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-ink-1"
        >
          {stage.title}
        </h2>
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink-muted">
          {stage.tasks.length}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {isCollapsible && (
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-label={collapsed ? `Expand ${stage.title}` : `Collapse ${stage.title}`}
              onClick={() => setCollapsed((c) => !c)}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink-1"
            >
              {collapsed ? (
                <ChevronRight className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            aria-label={`Add card to ${stage.title}`}
            onClick={openAdd}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md bg-surface-2 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-2">
            {stage.tasks.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-surface-0/40 px-4 py-7 text-center">
                <p className="text-xs text-ink-muted">Drop a card here</p>
                <button
                  type="button"
                  onClick={openAdd}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-surface-2 px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  Add card
                </button>
              </div>
            ) : (
              stage.tasks.map((task) => (
                <DraggableKanbanCard key={task.id} task={task} stage={stage} board={board} ctrl={ctrl} />
              ))
            )}
          </div>

          {adding ? (
            <form onSubmit={submit} className="shrink-0 border-t border-line p-2.5">
              <label htmlFor={`quick-add-${stage.id}`} className="sr-only">
                New card title for {stage.title}
              </label>
              <input
                id={`quick-add-${stage.id}`}
                autoFocus
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setAdding(false);
                    setTitle("");
                  }
                }}
                placeholder="Card title…"
                className="h-9 w-full rounded-md border border-line-strong bg-surface-0 px-2.5 text-base text-ink-1 placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
              <div className="mt-1.5 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setTitle("");
                  }}
                  className="inline-flex h-7 cursor-pointer items-center rounded-md bg-transparent px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !title.trim()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-accent px-2 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent/90 disabled:pointer-events-none disabled:opacity-50"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  Add
                </button>
              </div>
            </form>
          ) : stage.tasks.length > 0 ? (
            <button
              type="button"
              onClick={openAdd}
              className="mx-3 mb-3 flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-surface-2 px-2 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Add card
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function BoardKanban({
  board,
  ctrl,
  projectId,
}: {
  board: BoardController;
  ctrl: WorkspaceController;
  projectId: number;
}) {
  const [activeDrag, setActiveDrag] = useState<{ task: Task; stage: StageGroup } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { task?: Task; stage?: StageGroup } | undefined;
    if (data?.task && data.stage) setActiveDrag({ task: data.task, stage: data.stage });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const data = event.active.data.current as
      | { task?: Task; stageId?: string; stage?: StageGroup }
      | undefined;
    const task = data?.task ?? activeDrag?.task;
    const sourceStageId = data?.stageId;
    setActiveDrag(null);
    const overId = event.over ? String(event.over.id) : "";
    if (!task || !overId.startsWith("stage:")) return;
    const targetId = overId.slice("stage:".length);
    if (targetId === sourceStageId) return;
    const target = board.stages.find((s) => s.id === targetId);
    if (!target) return;
    if (target.kind === "done") {
      board.onMoveToDone(task);
      return;
    }
    if (target.bucketId === null) return;
    void board.onPlaceTask(task.id, target.bucketId, task);
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveDrag(null)}
    >
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div
          className="flex shrink-0 gap-2 overflow-x-auto px-4 pb-1 pt-3 sm:hidden"
          aria-label="Jump to stage"
        >
          {board.stages.map((stage) => (
            <button
              key={stage.id}
              type="button"
              onClick={() =>
                document
                  .getElementById(`kanban-col-${stage.id}`)
                  ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" })
              }
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface-1 px-3 py-1 text-xs font-medium text-ink-2 transition-colors active:bg-surface-3"
            >
              <span className={cn("size-1.5 rounded-full", stageDotClass(stage.kind))} aria-hidden="true" />
              {stage.title}
              <span className="tabular-nums text-ink-muted">{stage.tasks.length}</span>
            </button>
          ))}
        </div>
        <div className="kanban-scroll flex h-full min-h-0 snap-x snap-mandatory items-start gap-4 overflow-x-auto overflow-y-hidden px-4 py-4 sm:snap-none sm:px-5 sm:py-5">
          {board.stages.map((stage) => (
            <KanbanColumn
              key={stage.id}
              stage={stage}
              board={board}
              ctrl={ctrl}
              projectId={projectId}
            />
          ))}
        </div>
      </div>
      <DragOverlay>
        {activeDrag ? (
          <div className="w-[316px] rotate-[1.5deg] scale-[1.02]">
            <KanbanCardBody
              task={activeDrag.task}
              stage={activeDrag.stage}
              board={board}
              ctrl={ctrl}
              overlay
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function BoardListRow({
  task,
  stage,
  board,
  ctrl,
}: {
  task: Task;
  stage: StageGroup;
  board: BoardController;
  ctrl: WorkspaceController;
}) {
  const rowDone = task.done && stage.kind !== "maybe";
  const title = task.title || "Untitled card";
  const due = dueBadge(task.due_date);
  const tags = task.labels ?? [];
  return (
    <li className="flex items-start gap-2.5 border-b border-line px-4 py-2.5 transition-colors last:border-b-0 hover:bg-surface-2/60">
      <button
        type="button"
        aria-label={rowDone ? `Reopen task: ${title}` : `Mark task done: ${title}`}
        aria-pressed={rowDone}
        onClick={() => board.onToggleDone(task)}
        className={cn(
          "mt-0.5 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          rowDone
            ? "border-ok bg-ok text-white"
            : "border-line-strong bg-surface-1 text-ink-muted hover:border-ok hover:text-ok"
        )}
      >
        {rowDone ? <Check className="size-3" aria-hidden="true" /> : <Circle className="size-3" aria-hidden="true" />}
      </button>
      <button
        type="button"
        id={`l2-card-${task.id}`}
        onClick={() => ctrl.openCard(task.id)}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 bg-transparent text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span
          className={cn(
            "break-words text-sm font-medium leading-snug",
            rowDone ? "text-ink-2" : "text-ink-1"
          )}
        >
          {title}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-1 px-1.5 py-0.5 font-medium text-ink-2">
            <span className={cn("size-1.5 rounded-full", stageDotClass(stage.kind))} aria-hidden="true" />
            {stage.title}
          </span>
          {task.is_favorite && (
            <span className="inline-flex items-center gap-1 font-medium text-gold">
              <Star className="size-3" aria-hidden="true" />
              Golden
            </span>
          )}
          {due && (
            <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium", due.className)}>
              <Calendar className="size-3" aria-hidden="true" />
              {due.label}
            </span>
          )}
          {tags.slice(0, 3).map((label) => (
            <span
              key={label.id}
              className="inline-flex max-w-[8rem] items-center gap-1 truncate rounded border border-line bg-surface-1 px-1.5 py-0.5 font-medium text-ink-2"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-accent"
                style={{ backgroundColor: label.hex_color || undefined }}
                aria-hidden="true"
              />
              <span className="truncate">{label.title}</span>
            </span>
          ))}
          {tags.length > 3 && <span>+{tags.length - 3}</span>}
        </span>
      </button>
    </li>
  );
}

function BoardListView({ board, ctrl }: { board: BoardController; ctrl: WorkspaceController }) {
  return (
    <div className="h-full overflow-y-auto bg-surface-0">
      <div className="mx-auto max-w-5xl px-4 py-4 sm:px-5">
        {board.stages.map((stage) => (
          <section
            key={stage.id}
            aria-labelledby={`l2-group-${stage.id}`}
            className="mb-4 overflow-hidden rounded-xl border border-line bg-surface-1/60"
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <StageDot kind={stage.kind} />
              <h2
                id={`l2-group-${stage.id}`}
                className="text-[13px] font-semibold tracking-tight text-ink-1"
              >
                {stage.title}
              </h2>
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink-muted">
                {stage.tasks.length}
              </span>
            </div>
            {stage.tasks.length === 0 ? (
              <p className="px-4 py-3 text-xs text-ink-muted">No cards</p>
            ) : (
              <ul>
                {stage.tasks.map((task) => (
                  <BoardListRow
                    key={task.id}
                    task={task}
                    stage={stage}
                    board={board}
                    ctrl={ctrl}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function WorkspaceListRow({ task, ctrl }: { task: WorkspaceTask; ctrl: WorkspaceController }) {
  const update = useUpdateTask(task.project_id);
  const title = task.title || "Untitled card";
  const due = dueBadge(task.due_date);
  const tags = task.labels ?? [];
  const steps = parseSteps(task.description);
  const stepsDone = steps.filter((s) => s.done).length;
  return (
    <li className="flex items-start gap-2.5 border-b border-line px-4 py-2.5 transition-colors last:border-b-0 hover:bg-surface-2/60">
      <button
        type="button"
        aria-label={task.done ? `Reopen task: ${title}` : `Mark task done: ${title}`}
        aria-pressed={task.done}
        onClick={() => update.mutate({ tid: task.id, patch: { done: !task.done } })}
        className={cn(
          "mt-0.5 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          task.done
            ? "border-ok bg-ok text-white"
            : "border-line-strong bg-surface-1 text-ink-muted hover:border-ok hover:text-ok"
        )}
      >
        {task.done ? <Check className="size-3" aria-hidden="true" /> : <Circle className="size-3" aria-hidden="true" />}
      </button>
      <button
        type="button"
        id={`l2-card-${task.id}`}
        onClick={() => ctrl.openCard(task.id)}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 bg-transparent text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span
          className={cn(
            "break-words text-sm font-medium leading-snug",
            task.done ? "text-ink-2" : "text-ink-1"
          )}
        >
          {title}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-1 px-1.5 py-0.5 font-medium text-ink-2">
            <span
              className="size-2 rounded-[2px]"
              style={{ backgroundColor: boardColor(task.pid) }}
              aria-hidden="true"
            />
            <span className="max-w-[10rem] truncate">{task.project || `Board #${task.pid}`}</span>
          </span>
          {task.is_favorite && (
            <span className="inline-flex items-center gap-1 font-medium text-gold">
              <Star className="size-3" aria-hidden="true" />
              Golden
            </span>
          )}
          {due && (
            <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium", due.className)}>
              <Calendar className="size-3" aria-hidden="true" />
              {due.label}
            </span>
          )}
          {steps.length > 0 && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <ListChecks className="size-3" aria-hidden="true" />
              {stepsDone}/{steps.length}
            </span>
          )}
          {tags.slice(0, 3).map((label) => (
            <span
              key={label.id}
              className="inline-flex max-w-[8rem] items-center gap-1 truncate rounded border border-line bg-surface-1 px-1.5 py-0.5 font-medium text-ink-2"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-accent"
                style={{ backgroundColor: label.hex_color || undefined }}
                aria-hidden="true"
              />
              <span className="truncate">{label.title}</span>
            </span>
          ))}
          {tags.length > 3 && <span>+{tags.length - 3}</span>}
        </span>
      </button>
    </li>
  );
}

function WorkspaceListView({
  ctrl,
  route,
  filters,
  clearFilters,
}: {
  ctrl: WorkspaceController;
  route: Route;
  filters: BoardFilters;
  clearFilters: () => void;
}) {
  const meId = ctrl.me?.id;
  const hasActiveFilters = !!(filters.text.trim() || filters.golden || filters.mine || filters.labelId !== null);
  const list = routeTasks(ctrl, route)
    .filter((t) => matchesFilters(t, filters, meId))
    .sort((a, b) => +new Date(b.updated) - +new Date(a.updated));

  const groupMap = new Map<number, { title: string; items: WorkspaceTask[] }>();
  for (const task of list) {
    let group = groupMap.get(task.pid);
    if (!group) {
      group = { title: task.project || `Board #${task.pid}`, items: [] };
      groupMap.set(task.pid, group);
    }
    group.items.push(task);
  }
  const groups = [...groupMap.entries()];

  const newCardButton = (
    <button
      type="button"
      onClick={() => ctrl.onAddCard(route.kind === "board" ? { projectId: route.pid } : undefined)}
      className={secondaryButton}
    >
      <Plus className="size-4" aria-hidden="true" />
      New card
    </button>
  );

  return (
    <div className="h-full overflow-y-auto bg-surface-0">
      <div className="mx-auto max-w-5xl px-4 py-4 sm:px-5">
        {list.length === 0 ? (
          hasActiveFilters ? (
            <EmptyState
              icon={<Search className="size-5" aria-hidden="true" />}
              title="No cards match these filters"
              body="Try a different word, or clear the Mine, Golden, and Tag filters."
            >
              <button type="button" onClick={clearFilters} className={secondaryButton}>
                <RotateCcw className="size-4" aria-hidden="true" />
                Clear filters
              </button>
              {newCardButton}
            </EmptyState>
          ) : route.kind === "assigned" ? (
            <EmptyState
              icon={<User className="size-5" aria-hidden="true" />}
              title="Nothing assigned to you yet"
              body="Open a card and assign it to yourself, or add a new card for your next piece of work."
            >
              {newCardButton}
            </EmptyState>
          ) : route.kind === "added" ? (
            <EmptyState
              icon={<Inbox className="size-5" aria-hidden="true" />}
              title="You haven’t added any cards yet"
              body="New cards you create on any board show up here so you can find them quickly."
            >
              {newCardButton}
            </EmptyState>
          ) : (
            <EmptyState
              icon={<Star className="size-5" aria-hidden="true" />}
              title="No golden cards yet"
              body="Open a card and mark it golden to keep it here for quick access."
            >
              <button
                type="button"
                onClick={() => ctrl.navigate({ kind: "home" })}
                className={secondaryButton}
              >
                <Inbox className="size-4" aria-hidden="true" />
                Browse overview
              </button>
              {newCardButton}
            </EmptyState>
          )
        ) : (
          groups.map(([pid, group]) => (
            <section
              key={pid}
              aria-labelledby={`l2-group-${pid}`}
              className="mb-4 overflow-hidden rounded-xl border border-line bg-surface-1/60"
            >
              <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <span
                  className="size-2.5 shrink-0 rounded-[3px]"
                  style={{ backgroundColor: boardColor(pid) }}
                  aria-hidden="true"
                />
                <h2
                  id={`l2-group-${pid}`}
                  className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-ink-1"
                >
                  {group.title}
                </h2>
                <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink-muted">
                  {group.items.length}
                </span>
              </div>
              <ul>
                {group.items.map((task) => (
                  <WorkspaceListRow key={task.id} task={task} ctrl={ctrl} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function BoardOverviewCard({
  project,
  index,
  ctrl,
}: {
  project: Project;
  index: number;
  ctrl: WorkspaceController;
}) {
  const tasks = ctrl.workspaceTasks.filter((t) => t.pid === project.id);
  const done = tasks.filter((t) => t.done).length;
  const open = tasks.length - done;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return (
    <button
      type="button"
      onClick={() => ctrl.navigate({ kind: "board", pid: project.id })}
      className="flex cursor-pointer flex-col gap-3 rounded-xl border border-line bg-surface-1 p-4 text-left transition-[border-color,transform] duration-150 hover-fine:-translate-y-[1px] hover-fine:border-line-strong"
    >
      <span className="flex items-start gap-2">
        <span
          className="mt-0.5 size-2.5 shrink-0 rounded-[3px]"
          style={{ backgroundColor: PALETTE[index % PALETTE.length] }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold tracking-tight text-ink-1">
            {project.title || `Board #${project.id}`}
          </span>
          {project.description?.trim() && (
            <span className="mt-0.5 block truncate text-xs text-ink-muted">{project.description.trim()}</span>
          )}
        </span>
      </span>
      <span className="block">
        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className="mt-2 flex items-center gap-2 text-[11px] font-medium tabular-nums text-ink-muted">
          <span>{open} open</span>
          <span aria-hidden="true">·</span>
          <span>{done} done</span>
          <span className="ml-auto">{tasks.length} cards</span>
        </span>
      </span>
    </button>
  );
}

function CompactTaskPanel({
  title,
  empty,
  tasks,
  ctrl,
}: {
  title: string;
  empty: string;
  tasks: WorkspaceTask[];
  ctrl: WorkspaceController;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface-1/60 p-3">
      <h2 className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
        {title}
      </h2>
      {tasks.length === 0 ? (
        <p className="px-1 py-4 text-xs text-ink-muted">{empty}</p>
      ) : (
        <ul>
          {tasks.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => ctrl.openCard(t.id)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md bg-transparent px-1.5 py-1.5 text-left transition-colors hover:bg-surface-2"
              >
                {t.is_favorite ? (
                  <Star className="size-3.5 shrink-0 fill-current text-gold" aria-hidden="true" />
                ) : t.done ? (
                  <Check className="size-3.5 shrink-0 text-ok" aria-hidden="true" />
                ) : (
                  <Circle className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                )}
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px] font-medium",
                    t.done ? "text-ink-2" : "text-ink-1"
                  )}
                >
                  {t.title || "Untitled card"}
                </span>
                <span className="hidden max-w-[30%] truncate text-[11px] text-ink-muted sm:inline">
                  {t.project}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OverviewView({
  ctrl,
  filters,
}: {
  ctrl: WorkspaceController;
  filters: BoardFilters;
}) {
  const meId = ctrl.me?.id;
  const filtered = ctrl.workspaceTasks.filter((t) => matchesFilters(t, filters, meId));
  const recent = [...filtered]
    .sort((a, b) => +new Date(b.updated) - +new Date(a.updated))
    .slice(0, 6);
  const priority = [...filtered]
    .sort(
      (a, b) =>
        Number(!!b.is_favorite) - Number(!!a.is_favorite) ||
        +new Date(b.updated) - +new Date(a.updated)
    )
    .slice(0, 6);

  if (ctrl.projects.length === 0) {
    return (
      <div className="h-full overflow-y-auto bg-surface-0">
        <EmptyState
          icon={<FolderKanban className="size-5" aria-hidden="true" />}
          title="No boards yet"
          body="Create your first board to give cards a place to move through."
        >
          <button type="button" onClick={ctrl.onAddBoard} className={secondaryButton}>
            <Plus className="size-4" aria-hidden="true" />
            New board
          </button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-0">
      <div className="mx-auto max-w-6xl px-4 py-4 sm:px-5 sm:py-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ctrl.projects.map((project, index) => (
            <BoardOverviewCard key={project.id} project={project} index={index} ctrl={ctrl} />
          ))}
          <button
            type="button"
            onClick={ctrl.onAddBoard}
            className="flex min-h-[132px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-1/40 p-4 text-ink-2 transition-colors hover:border-accent hover:bg-surface-2 hover:text-ink-1"
          >
            <span className="flex size-8 items-center justify-center rounded-lg border border-line bg-surface-2">
              <Plus className="size-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-medium">New board</span>
          </button>
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <CompactTaskPanel
            title="Priority"
            empty="Golden cards and active work appear here."
            tasks={priority}
            ctrl={ctrl}
          />
          <CompactTaskPanel
            title="Recent"
            empty="Recently updated cards appear here."
            tasks={recent}
            ctrl={ctrl}
          />
        </div>
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors",
        active
          ? "border-line-strong bg-surface-3 text-ink-1"
          : "border-line bg-surface-1 text-ink-2 hover:bg-surface-2 hover:text-ink-1"
      )}
    >
      {children}
      <span>{label}</span>
      {active && <Check className="size-3" aria-hidden="true" />}
    </button>
  );
}

export default function KanbanWorkspace({ ctrl }: { ctrl: WorkspaceController }) {
  const route = ctrl.route;
  const board = ctrl.board;
  const [localFilters, setLocalFilters] = useState<BoardFilters>(EMPTY_FILTERS);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"board" | "list">("board");

  const filters = board ? board.filters : localFilters;
  const hasActiveFilters = !!(filters.text.trim() || filters.golden || filters.mine || filters.labelId !== null);
  const activeLabel = filters.labelId !== null ? ctrl.labels.find((l) => l.id === filters.labelId) : undefined;

  const updateFilters = (patch: Partial<BoardFilters>) => {
    if (board) {
      board.setFilters((f) => ({ ...f, ...patch }));
      return;
    }
    setLocalFilters((f) => ({ ...f, ...patch }));
  };

  const clearFilters = () => {
    if (board) board.clearFilters();
    else setLocalFilters(EMPTY_FILTERS);
  };

  const meId = ctrl.me?.id;
  const counts = useMemo<SidebarCounts>(
    () => ({
      open: ctrl.workspaceTasks.filter((t) => !t.done).length,
      assigned:
        meId === undefined
          ? 0
          : ctrl.workspaceTasks.filter((t) => (t.assignees ?? []).some((a) => a.id === meId)).length,
      golden: ctrl.workspaceTasks.filter((t) => t.is_favorite).length,
      added: meId === undefined ? 0 : ctrl.workspaceTasks.filter((t) => t.created_by?.id === meId).length,
    }),
    [ctrl.workspaceTasks, meId]
  );

  const projectsError = ctrl.projectsError;
  const projectsUnavailable = !!projectsError && ctrl.projects.length === 0;
  const boardError = route.kind === "board" && !!board?.isError;
  const missingBoard =
    route.kind === "board" &&
    !ctrl.projectsLoading &&
    !projectsUnavailable &&
    !boardError &&
    ctrl.projects.length > 0 &&
    !ctrl.projects.some((p) => p.id === route.pid);
  const loading =
    (ctrl.projectsLoading && ctrl.projects.length === 0) ||
    (route.kind === "board" && !!board?.isLoading);

  const title = routeTitle(route, ctrl);
  const allStages = board?.allStagesUnfiltered ?? [];
  const boardOpenCount = allStages
    .filter((s) => s.kind !== "done")
    .reduce((n, s) => n + s.tasks.length, 0);
  const boardDoneCount = allStages.find((s) => s.kind === "done")?.tasks.length ?? 0;

  const filteredWorkspaceCount = routeTasks(ctrl, route).filter((t) =>
    matchesFilters(t, filters, meId)
  ).length;
  const counterLabel =
    route.kind === "board"
      ? `${boardOpenCount} open · ${boardDoneCount} done`
      : `${filteredWorkspaceCount} cards`;

  const content = (() => {
    if (projectsUnavailable) {
      return (
        <main className="flex min-h-0 flex-1 items-center justify-center">
          <ErrorState
            title="Couldn’t load your workspace"
            message={projectsError instanceof Error ? projectsError.message : "The server did not respond."}
            onRetry={ctrl.refetchProjects}
          />
        </main>
      );
    }
    if (boardError) {
      return (
        <main className="flex min-h-0 flex-1 items-center justify-center">
          <ErrorState
            title="Couldn’t load this board"
            message="The board or its stages could not be loaded. Check your connection and try again."
            onRetry={() => board?.refetch()}
          />
        </main>
      );
    }
    if (missingBoard) {
      return (
        <main className="flex min-h-0 flex-1 items-center justify-center">
          <ErrorState
            title="Board not found"
            message="This board may have been removed. Pick another board from the switcher, or go back home."
            onRetry={ctrl.refetchProjects}
          >
            <button
              type="button"
              onClick={() => ctrl.navigate({ kind: "home" })}
              className={secondaryButton}
            >
              Go home
            </button>
          </ErrorState>
        </main>
      );
    }
    if (loading) {
      return (
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <WorkspaceSkeleton />
        </main>
      );
    }

    return (
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface-0/85 px-4 py-2.5 backdrop-blur-md sm:px-5">
          <div className="mr-auto flex min-w-0 items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight text-ink-1">{title}</h1>
            <span className="shrink-0 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium tabular-nums text-ink-2">
              {counterLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {route.kind === "board" && (
              <div
                role="group"
                aria-label="View"
                className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface-1 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "board"}
                  onClick={() => setViewMode("board")}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors",
                    viewMode === "board"
                      ? "bg-surface-3 text-ink-1 shadow-sm"
                      : "bg-surface-1 text-ink-2 hover:bg-surface-2 hover:text-ink-1"
                  )}
                >
                  <LayoutGrid className="size-3.5" aria-hidden="true" />
                  Board
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  onClick={() => setViewMode("list")}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors",
                    viewMode === "list"
                      ? "bg-surface-3 text-ink-1 shadow-sm"
                      : "bg-surface-1 text-ink-2 hover:bg-surface-2 hover:text-ink-1"
                  )}
                >
                  <List className="size-3.5" aria-hidden="true" />
                  List
                </button>
              </div>
            )}

            <div className="relative">
              <label htmlFor="l2-filter" className="sr-only">
                Filter cards
              </label>
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                id="l2-filter"
                type="search"
                value={filters.text}
                onChange={(e) => updateFilters({ text: e.target.value })}
                placeholder="Filter cards…"
                className="h-9 w-[168px] rounded-md border border-line bg-surface-1 pl-8 pr-7 text-base text-ink-1 placeholder:text-ink-muted focus-visible:border-accent sm:w-[190px]"
              />
              {!filters.text && (
                <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 sm:inline">
                  F
                </kbd>
              )}
            </div>

            <FilterChip
              active={filters.mine}
              onClick={() => updateFilters({ mine: !filters.mine })}
              label="Mine"
            >
              <User className="size-3.5" aria-hidden="true" />
            </FilterChip>
            <FilterChip
              active={filters.golden}
              onClick={() => updateFilters({ golden: !filters.golden })}
              label="Golden"
            >
              <Star className="size-3.5" aria-hidden="true" />
            </FilterChip>

            <div className="relative">
              <label htmlFor="l2-tag-filter" className="sr-only">
                Filter by tag
              </label>
              <Tag
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <select
                id="l2-tag-filter"
                aria-label="Filter by tag"
                value={filters.labelId === null ? "" : String(filters.labelId)}
                onChange={(e) => updateFilters({ labelId: e.target.value === "" ? null : Number(e.target.value) })}
                className="h-9 w-[104px] cursor-pointer appearance-none rounded-md border border-line bg-surface-1 pl-8 pr-6 text-base text-ink-1 focus-visible:border-accent"
              >
                <option value="">{activeLabel ? activeLabel.title : "Tag"}</option>
                {ctrl.labels.map((label) => (
                  <option key={label.id} value={label.id}>
                    {label.title}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md bg-transparent px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink-1"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Clear
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                ctrl.onAddCard(route.kind === "board" ? { projectId: route.pid } : undefined)
              }
              className={cn(primaryButton, "hidden md:inline-flex")}
            >
              <Plus className="size-4" aria-hidden="true" />
              New card
            </button>
          </div>
        </div>

        {ctrl.failedProjects.length > 0 && (
          <div
            role="status"
            className="flex shrink-0 items-start gap-2 border-b border-line bg-surface-1 px-4 py-2 text-xs text-ink-2 sm:px-5"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden="true" />
            <span>
              Couldn’t load: <strong className="font-semibold text-ink-1">{ctrl.failedProjects.join(", ")}</strong>.
              Counts are incomplete.
            </span>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {route.kind === "home" ? (
            <OverviewView ctrl={ctrl} filters={filters} />
          ) : route.kind === "board" && board ? (
            hasActiveFilters && board.totalMatching === 0 ? (
              <div className="h-full overflow-y-auto bg-surface-0">
                <EmptyState
                  icon={<Search className="size-5" aria-hidden="true" />}
                  title="No cards match these filters"
                  body="Try a different word, or clear the Mine, Golden, and Tag filters."
                >
                  <button type="button" onClick={clearFilters} className={secondaryButton}>
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Clear filters
                  </button>
                  <button
                    type="button"
                    onClick={() => ctrl.onAddCard({ projectId: route.pid })}
                    className={secondaryButton}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    New card
                  </button>
                </EmptyState>
              </div>
            ) : viewMode === "board" ? (
              <BoardKanban board={board} ctrl={ctrl} projectId={route.pid} />
            ) : (
              <BoardListView board={board} ctrl={ctrl} />
            )
          ) : (
            <WorkspaceListView
              ctrl={ctrl}
              route={route}
              filters={filters}
              clearFilters={clearFilters}
            />
          )}
        </div>
      </main>
    );
  })();

  return (
    <div
      data-layout="linear-kanban"
      className="flex h-dvh w-full overflow-hidden overflow-x-hidden bg-surface-0 text-ink-1"
    >
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-line bg-surface-1 transition-[width] duration-200 md:flex",
          sidebarCollapsed ? "w-[60px]" : "w-[228px]"
        )}
      >
        <SidebarContent
          ctrl={ctrl}
          route={route}
          collapsed={sidebarCollapsed}
          counts={counts}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className="sticky top-0 z-40 flex h-13 shrink-0 items-center gap-2 border-b border-line bg-surface-1/95 px-3 backdrop-blur-md md:hidden"
          style={{
            paddingTop: "env(safe-area-inset-top)",
            height: "calc(3.25rem + env(safe-area-inset-top))",
          }}
        >
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1"
          >
            <Menu className="size-4" aria-hidden="true" />
          </button>
          <BoardSwitcher ctrl={ctrl} route={route} />
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-label="Search cards"
              onClick={() => ctrl.setSearchOpen(true)}
              className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink-1"
            >
              <Search className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="New card"
              onClick={() =>
                ctrl.onAddCard(route.kind === "board" ? { projectId: route.pid } : undefined)
              }
              className="pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-accent px-2.5 text-sm font-semibold text-accent-ink shadow-[0_1px_12px_rgba(94,106,210,0.35)] transition-colors hover:bg-accent/90"
            >
              <Plus className="size-4" aria-hidden="true" />
              New
            </button>
          </div>
        </header>

        {content}
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/60"
          />
          <div className="absolute inset-y-0 left-0 flex w-[272px] max-w-[85vw] flex-col border-r border-line bg-surface-1 shadow-2xl">
            <SidebarContent
              ctrl={ctrl}
              route={route}
              collapsed={false}
              counts={counts}
              onNavigate={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      {ctrl.searchOpen && <SearchPalette ctrl={ctrl} />}
    </div>
  );
}
