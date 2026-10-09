import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

interface AppState {
  cardId: number | null;
  toastMsg: string | null;
  openCard: (id: number | null) => void;
  toast: (msg: string) => void;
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
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const timer = useRef(0);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  return <Ctx.Provider value={{ cardId, toastMsg, openCard: setCardId, toast }}>{children}</Ctx.Provider>;
}
