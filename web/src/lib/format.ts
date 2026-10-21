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

/**
 * Split on any line ending, remembering which one was used. Vikunja returns
 * whatever was stored; a description written on Windows can be CRLF.
 */
function splitLines(desc: string): { lines: string[]; eol: string } {
  const src = String(desc ?? "");
  const eol = src.includes("\r\n") ? "\r\n" : "\n";
  return { lines: src.split(/\r?\n/), eol };
}

/**
 * Checklist-looking lines inside fenced code are code, not steps. Without this
 * mask, rendering markdown would strip a `- [ ]` line out of a fence and show
 * it in the checklist instead of the description.
 */
function fenceMask(lines: string[]): boolean[] {
  const masked = new Array<boolean>(lines.length).fill(false);
  let open: { char: string; size: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^ {0,3}(`{3,}|~{3,})/);
    if (open) {
      masked[i] = true;
      if (m && m[1][0] === open.char && m[1].length >= open.size) open = null;
    } else if (m) {
      open = { char: m[1][0], size: m[1].length };
      masked[i] = true;
    }
  }
  return masked;
}

const STEP = /^(\s*[-*+]\s*)\[( |x|X)\](.*)$/;

export function parseSteps(desc: string): Step[] {
  const { lines } = splitLines(desc);
  const masked = fenceMask(lines);
  const steps: Step[] = [];
  lines.forEach((line, index) => {
    if (masked[index]) return;
    const m = line.match(STEP);
    if (m) steps.push({ index, done: m[2] !== " ", text: m[3].trim() });
  });
  return steps;
}

export function stripSteps(desc: string): string {
  const { lines, eol } = splitLines(desc);
  const masked = fenceMask(lines);
  return lines
    .filter((line, i) => masked[i] || !STEP.test(line))
    .join(eol)
    .trim();
}

export function flipStep(desc: string, index: number): string {
  const { lines, eol } = splitLines(desc);
  const m = lines[index]?.match(STEP);
  if (m) lines[index] = `${m[1]}[${m[2] === " " ? "x" : " "}]${m[3]}`;
  return lines.join(eol);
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
