export function ago(iso: string): string {
  const d = new Date(iso).getTime();
  if (!d) return "";
  const mins = Math.max(0, (Date.now() - d) / 60000);
  if (mins < 60) return `${Math.floor(mins)}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

export function initials(name: string): string {
  return (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}

export interface Step {
  index: number;
  done: boolean;
  text: string;
}

export function parseSteps(desc: string): Step[] {
  return String(desc || "")
    .split("\n")
    .map((ln, i) => {
      const m = ln.match(/^(\s*[-*]\s*)\[( |x|X)\](.*)$/);
      return m ? { index: i, done: m[2] !== " ", text: m[3].trim() } : null;
    })
    .filter((s): s is Step => s !== null);
}

export function stripSteps(desc: string): string {
  return String(desc || "")
    .replace(/^\s*[-*]\s*\[[ xX]\].*$/gim, "")
    .trim();
}

export function flipStep(desc: string, index: number): string {
  const lines = String(desc || "").split("\n");
  const m = lines[index]?.match(/^(\s*[-*]\s*)\[( |x|X)\](.*)$/);
  if (m) lines[index] = `${m[1]}[${m[2] === " " ? "x" : " "}]${m[3]}`;
  return lines.join("\n");
}

export function stepCount(desc: string): { done: number; total: number } {
  const steps = parseSteps(desc);
  return { done: steps.filter((s) => s.done).length, total: steps.length };
}

export function dueChip(due: string): { text: string; cls: string } | null {
  const t = new Date(due).getTime();
  if (!t || due.startsWith("0001")) return null;
  const days = Math.ceil((t - Date.now()) / 86400000);
  const label = new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (days < 0) return { text: `overdue ${label}`, cls: "bg-ctp-red text-ctp-crust" };
  if (days === 0) return { text: "today", cls: "bg-ctp-yellow text-ctp-crust" };
  if (days === 1) return { text: "tomorrow", cls: "bg-ctp-yellow text-ctp-crust" };
  if (days <= 7) return { text: label, cls: "bg-ctp-peach text-ctp-crust" };
  return { text: label, cls: "bg-ctp-surface1 text-ctp-subtext0" };
}
