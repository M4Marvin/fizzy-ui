// oxlint-disable react/only-export-components -- provider, hooks and storage helpers share this module
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { safeGetItem, safeRemoveItem, safeSetItem } from "@/lib/api";

export type ToastKind = "ok" | "error";
export type ToastVariant = "default" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  /** Legacy aliases kept so existing toast renderers keep working. */
  msg: string;
  kind: ToastKind;
  text: string;
  variant: ToastVariant;
  action?: ToastAction;
  /** Set just before removal so the exit keyframe can play. */
  leaving: boolean;
  paused: boolean;
}

export interface ToastOptions {
  kind?: ToastKind;
  variant?: ToastVariant;
  action?: ToastAction;
  duration?: number;
}

export type Theme = "system" | "light" | "dark";

interface AppState {
  cardId: number | null;
  toasts: ToastItem[];
  /** Global tag filter, set from the J-menu and applied to the open board. */
  labelFilter: number | null;
  theme: Theme;
  openCard: (id: number | null) => void;
  toast: (msg: string, kindOrOptions?: ToastKind | ToastOptions) => number;
  pauseToast: (id: number) => void;
  resumeToast: (id: number) => void;
  dismissToast: (id: number) => void;
  setLabelFilter: (id: number | null) => void;
  setTheme: (theme: Theme) => void;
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
    const raw: unknown = JSON.parse(safeGetItem(PINS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (p): p is Pin =>
        !!p &&
        typeof p === "object" &&
        typeof (p as Pin).id === "number" &&
        typeof (p as Pin).title === "string" &&
        typeof (p as Pin).project === "string" &&
        typeof (p as Pin).pid === "number"
    );
  } catch {
    return [];
  }
}
export function setPins(pins: Pin[]) {
  safeSetItem(PINS_KEY, JSON.stringify(pins.slice(0, 30)));
  window.dispatchEvent(new Event("fizzy:pins"));
}

const COLOR_KEY = "fizzy-ui-bucket-colors";
export function getBucketColors(): Record<number, string> {
  try {
    const raw: unknown = JSON.parse(safeGetItem(COLOR_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<number, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      const id = Number(key);
      if (Number.isFinite(id) && typeof value === "string") out[id] = value;
    }
    return out;
  } catch {
    return {};
  }
}
export function setBucketColor(bid: number, color: string) {
  const m = getBucketColors();
  m[bid] = color;
  safeSetItem(COLOR_KEY, JSON.stringify(m));
}

/** Drop everything scoped to the signed-in user so a new login starts clean. */
export function clearUserState() {
  safeRemoveItem(PINS_KEY);
  safeRemoveItem(COLOR_KEY);
  window.dispatchEvent(new Event("fizzy:pins"));
  window.dispatchEvent(new Event("fizzy:user-cleared"));
}

const THEME_KEY = "fizzy-ui-theme";
export function getStoredTheme(): Theme {
  const v = safeGetItem(THEME_KEY);
  if (v === "light" || v === "system") return v;
  return "dark";
}
export function setStoredTheme(theme: Theme) {
  safeSetItem(THEME_KEY, theme);
}
function applyTheme(theme: Theme) {
  const resolved =
    theme === "system"
      ? window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  const meta = document.querySelector("meta[name='theme-color']");
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#09090B" : "#F8F8FA");
}

interface ToastTimer {
  timer: number | null;
  remaining: number;
  started: number;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [cardId, setCardId] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [labelFilter, setLabelFilter] = useState<number | null>(null);
  const [theme, setThemeState] = useState<Theme>(getStoredTheme);
  const idRef = useRef(0);
  const timers = useRef(new Map<number, ToastTimer>());
  const pointerIn = useRef(false);
  const focusIn = useRef(false);
  const pausedAll = useRef(false);

  const clearTimer = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t?.timer != null) window.clearTimeout(t.timer);
    timers.current.delete(id);
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((list) => list.filter((t) => t.id !== id));
    },
    [clearTimer]
  );

  const beginDismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      window.setTimeout(() => dismissToast(id), 160);
    },
    [dismissToast, clearTimer]
  );

  const schedule = useCallback(
    (id: number, ms: number) => {
      clearTimer(id);
      if (ms <= 0) {
        beginDismiss(id);
        return;
      }
      if (pausedAll.current) {
        timers.current.set(id, { timer: null, remaining: ms, started: Date.now() });
        return;
      }
      const timer = window.setTimeout(() => beginDismiss(id), ms);
      timers.current.set(id, { timer, remaining: ms, started: Date.now() });
    },
    [beginDismiss, clearTimer]
  );

  const pauseToast = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (!t || t.timer == null) return;
    window.clearTimeout(t.timer);
    t.remaining = Math.max(0, t.remaining - (Date.now() - t.started));
    t.timer = null;
    setToasts((list) => list.map((x) => (x.id === id ? { ...x, paused: true } : x)));
  }, []);

  const resumeToast = useCallback(
    (id: number) => {
      const t = timers.current.get(id);
      setToasts((list) => list.map((x) => (x.id === id ? { ...x, paused: false } : x)));
      if (!t || t.timer != null) return;
      schedule(id, t.remaining);
    },
    [schedule]
  );

  const toast = useCallback(
    (msg: string, kindOrOptions: ToastKind | ToastOptions = "ok") => {
      const opts: ToastOptions = typeof kindOrOptions === "string" ? { kind: kindOrOptions } : kindOrOptions;
      const kind: ToastKind = opts.kind ?? (opts.variant === "error" ? "error" : "ok");
      const variant: ToastVariant = opts.variant ?? (kind === "error" ? "error" : "default");
      const id = ++idRef.current;
      setToasts((list) => [
        ...list.slice(-2),
        { id, msg, kind, text: msg, variant, action: opts.action, leaving: false, paused: pausedAll.current },
      ]);
      schedule(id, opts.duration ?? (kind === "error" ? 6000 : 2600));
      return id;
    },
    [schedule]
  );

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    setStoredTheme(next);
    applyTheme(next);
  }, []);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  // Pause auto-dismiss while the pointer or focus rests on the toast tray
  // (App marks it with data-toast-root), and resume when it leaves.
  useEffect(() => {
    const inTray = (target: EventTarget | null) => target instanceof Element && !!target.closest("[data-toast-root]");
    const sync = () => {
      const active = pointerIn.current || focusIn.current;
      if (active === pausedAll.current) return;
      pausedAll.current = active;
      if (active) {
        for (const id of [...timers.current.keys()]) pauseToast(id);
      } else {
        for (const id of [...timers.current.keys()]) resumeToast(id);
      }
    };
    const onPointerOver = (e: PointerEvent) => {
      if (inTray(e.target)) {
        pointerIn.current = true;
        sync();
      }
    };
    const onPointerOut = (e: PointerEvent) => {
      if (!inTray(e.target) || inTray(e.relatedTarget)) return;
      pointerIn.current = false;
      sync();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (inTray(e.target)) {
        focusIn.current = true;
        sync();
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!inTray(e.target) || inTray(e.relatedTarget)) return;
      focusIn.current = false;
      sync();
    };
    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
    };
  }, [pauseToast, resumeToast]);

  useEffect(() => {
    const onSignedOut = () => {
      clearUserState();
      setCardId(null);
      setLabelFilter(null);
    };
    window.addEventListener("fizzy:unauthorized", onSignedOut);
    // Signing in again (possibly as another user) also starts with clean state.
    window.addEventListener("fizzy:login", onSignedOut);
    return () => {
      window.removeEventListener("fizzy:unauthorized", onSignedOut);
      window.removeEventListener("fizzy:login", onSignedOut);
    };
  }, []);

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const t of map.values()) if (t.timer != null) window.clearTimeout(t.timer);
      map.clear();
    };
  }, []);

  const value = useMemo(
    () => ({
      cardId,
      toasts,
      labelFilter,
      theme,
      openCard: setCardId,
      toast,
      pauseToast,
      resumeToast,
      dismissToast,
      setLabelFilter,
      setTheme,
    }),
    [cardId, toasts, labelFilter, theme, toast, pauseToast, resumeToast, dismissToast, setTheme]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
