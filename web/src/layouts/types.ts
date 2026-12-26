import type { Dispatch, SetStateAction } from "react";
import type { Label, Notification, Project, Task, User } from "@/lib/api";
import type { WorkspaceTask } from "@/lib/queries";
import type { Pin, Theme } from "@/lib/store";

export type Route =
  | { kind: "home" }
  | { kind: "board"; pid: number }
  | { kind: "assigned" }
  | { kind: "added" }
  | { kind: "golden" };

export interface BoardFilters {
  text: string;
  golden: boolean;
  mine: boolean;
  labelId: number | null;
}

export interface StageGroup {
  id: string;
  bucketId: number | null;
  title: string;
  kind: "maybe" | "not-now" | "stage" | "done";
  tasks: Task[];
  isSynthetic?: boolean;
}

export interface BoardController {
  project: Project | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  stages: StageGroup[];
  allStagesUnfiltered: StageGroup[];
  filters: BoardFilters;
  setFilters: Dispatch<SetStateAction<BoardFilters>>;
  clearFilters: () => void;
  hasActiveFilters: boolean;
  totalMatching: number;
  onPlaceTask: (tid: number, bucketId: number, task?: Task) => Promise<void>;
  onToggleDone: (task: Task) => void;
  onMoveToDone: (task: Task) => void;
  onCreateStage: (title: string) => Promise<void>;
  onDeleteStage: (bucketId: number) => Promise<void>;
  onTidyStale: (days: number) => Promise<void>;
}

export interface WorkspaceController {
  route: Route;
  navigate: (route: Route) => void;

  projects: Project[];
  projectsLoading: boolean;
  projectsError: Error | null;
  refetchProjects: () => void;

  me: User | null | undefined;
  labels: Label[];
  notifications: Notification[];
  workspaceTasks: WorkspaceTask[];
  failedProjects: string[];

  pins: Pin[];
  togglePin: (task: Task) => void;

  theme: Theme;
  setTheme: (theme: Theme) => void;

  activeCardId: number | null;
  openCard: (id: number | null) => void;
  closeCard: () => void;

  onAddCard: (opts?: { projectId?: number; bucketId?: number }) => void;
  onQuickCreateCard: (projectId: number, title: string, bucketId?: number) => Promise<void>;
  onAddBoard: () => void;
  onLogout: () => void;

  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  focusFilter: () => void;

  board: BoardController | null;
}
