import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastKind = "ok" | "error";

export interface ToastItem {
  id: number;
  msg: string;
  kind: ToastKind;
  /** Set just before removal so the exit keyframe can play. */
  leaving: boolean;
}

interface AppState {
  cardId: number | null;
  toasts: ToastItem[];
  /** Global tag filter, set from the J-menu and applied to the open board. */
  labelFilter: number | null;
  openCard: (id: number | null) => void;
  toast: (msg: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  setLabelFilter: (id: number | null) => void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
};

export interface Pin {
  id: number;
  title: string;
  project: string;
  pid: number;
}
const PINS_KEY = "fizzy-ui-pins";
export function getPins(): Pin[] {
  try {
    return JSON.parse(localStorage.getItem(PINS_KEY) || "[]");
  } catch {
    return [];
  }
}
export function setPins(pins: Pin[]) {
  localStorage.setItem(PINS_KEY, JSON.stringify(pins.slice(0, 30)));
  window.dispatchEvent(new Event("fizzy:pins"));
}

const COLOR_KEY = "fizzy-ui-bucket-colors";
export function getBucketColors(): Record<number, string> {
  try {
    return JSON.parse(localStorage.getItem(COLOR_KEY) || "{}");
  } catch {
    return {};
  }
}
export function setBucketColor(bid: number, color: string) {
  const m = getBucketColors();
  m[bid] = color;
  localStorage.setItem(COLOR_KEY, JSON.stringify(m));
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [cardId, setCardId] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [labelFilter, setLabelFilter] = useState<number | null>(null);
  const idRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (msg: string, kind: ToastKind = "ok") => {
      const id = ++idRef.current;
      setToasts((list) => [...list.slice(-2), { id, msg, kind, leaving: false }]);
      window.setTimeout(() => {
        setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
        window.setTimeout(() => dismissToast(id), 160);
      }, kind === "error" ? 6000 : 2600);
    },
    [dismissToast]
  );

  const value = useMemo(
    () => ({ cardId, toasts, labelFilter, openCard: setCardId, toast, dismissToast, setLabelFilter }),
    [cardId, toasts, labelFilter, toast, dismissToast]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
