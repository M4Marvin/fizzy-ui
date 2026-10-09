import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { useApp } from "@/lib/store";
import { useMe, useProjects } from "@/lib/queries";
import { AddBoardDialog, AddCardDialog } from "@/components/AddDialogs";
import { GOLD_GRADIENT, GOLD_INK } from "@/lib/palette";

interface Item {
  id: number;
  title: string;
  project: string;
  pid: number;
  updated: string;
  created: string;
  done: boolean;
  golden: boolean;
}

function dayKey(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function ActivityColumn({ title, items }: { title: string; items: Item[] }) {
  const { openCard } = useApp();
  const byDay = new Map<string, Item[]>();
  items.forEach((t) => {
    const k = dayKey(t.updated);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push(t);
  });
  return (
    <div className="min-w-0">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-ctp-subtext0">{title} ({items.length})</h2>
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day} className="mb-3">
          <div className="mb-1 text-xs text-ctp-subtext0">{day}</div>
          <ul className="grid gap-1.5">
            {list.map((t) => (
              <li key={`${t.pid}-${t.id}`}>
                <button onClick={() => openCard(t.id)} className="block w-full rounded-lg border border-ctp-surface1 bg-ctp-mantle px-2.5 py-1.5 text-left text-sm transition-[border-color,transform] duration-150 ease-out active:scale-[0.99] hover:border-ctp-sapphire">
                  <span className="text-xs text-ctp-subtext0">{ago(t.updated)}</span>
                  <span className="ml-2">{t.golden && "🎫 "}<b>{t.project}</b> — {t.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {items.length === 0 && <p className="text-sm text-ctp-overlay0">Nothing here.</p>}
    </div>
  );
}

export function Home({ onBoard }: { onBoard: (pid: number) => void }) {
  const { data: projects = [] } = useProjects();
  const [boardOpen, setBoardOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);

  const activityQuery = useQuery({
    queryKey: ["home-activity", projects.map((p) => p.id)],
    queryFn: async () => {
      const counts: Record<number, number> = {};
      const items: Item[] = [];
      await Promise.all(
        projects.map(async (p) => {
          try {
            const tasks = await api.projectTasks(p.id);
            counts[p.id] = tasks.filter((t) => !t.done).length;
            tasks.forEach((t) =>
              items.push({
                id: t.id,
                title: t.title,
                project: p.title,
                pid: p.id,
                updated: t.updated,
                created: t.created,
                done: t.done,
                golden: t.is_favorite,
              })
            );
          } catch { /* skip */ }
        })
      );
      const day = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
      return {
        counts,
        added: items.filter((t) => day(t.created)).sort((a, b) => +new Date(b.created) - +new Date(a.created)),
        updated: items.filter((t) => day(t.updated) && !t.done).sort((a, b) => +new Date(b.updated) - +new Date(a.updated)),
        done: items.filter((t) => t.done && day(t.updated)).sort((a, b) => +new Date(b.updated) - +new Date(a.updated)),
      };
    },
    enabled: projects.length > 0,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (document.querySelector('[role="dialog"], [data-modal]')) return;
      if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        setBoardOpen(true);
      }
      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setCardOpen(true);
      }
    };
    const onBoard = () => setBoardOpen(true);
    const onCard = () => setCardOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("fizzy:add-board", onBoard);
    window.addEventListener("fizzy:add-card", onCard);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("fizzy:add-board", onBoard);
      window.removeEventListener("fizzy:add-card", onCard);
    };
  }, []);

  const counts = activityQuery.data?.counts ?? {};

  return (
    <div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {projects.map((p) => (
          <button key={p.id} onClick={() => onBoard(p.id)} className="rounded-xl border border-ctp-surface1 bg-ctp-mantle p-4 text-left shadow-sm transition-[border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.99] hover:border-ctp-sapphire">
            <h2 className="mb-1 text-base font-bold">{p.title}</h2>
            <div className="text-sm text-ctp-subtext0">{counts[p.id] ?? "…"} open</div>
          </button>
        ))}
        {projects.length === 0 && <p className="text-ctp-subtext0">No boards yet. Hit B.</p>}
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <ActivityColumn title="Added today" items={activityQuery.data?.added ?? []} />
        <ActivityColumn title="Updated today" items={activityQuery.data?.updated ?? []} />
        <ActivityColumn title="Done today" items={activityQuery.data?.done ?? []} />
      </div>
      <AddBoardDialog open={boardOpen} onOpenChange={setBoardOpen} onDone={onBoard} />
      <AddCardDialog open={cardOpen} onOpenChange={setCardOpen} onDone={onBoard} />
    </div>
  );
}

export function GoldenView() {
  const { openCard } = useApp();
  const { data: projects = [] } = useProjects();
  const q = useQuery({
    queryKey: ["golden", projects.map((p) => p.id)],
    queryFn: async () => {
      const out: Item[] = [];
      await Promise.all(
        projects.map(async (p) => {
          try {
            (await api.projectTasks(p.id))
              .filter((t) => t.is_favorite && !t.done)
              .forEach((t) =>
                out.push({ id: t.id, title: t.title, project: p.title, pid: p.id, updated: t.updated, created: t.created, done: t.done, golden: true })
              );
          } catch { /* skip */ }
        })
      );
      return out.sort((a, b) => +new Date(b.updated) - +new Date(a.updated));
    },
    enabled: projects.length > 0,
  });
  return (
    <div>
      <h2 className="mb-3 text-ctp-subtext0">🎫 Golden cards across every board</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {(q.data ?? []).map((t) => (
          <button
            key={t.id}
            onClick={() => openCard(t.id)}
            className="rounded-xl border border-ctp-peach p-3 text-left shadow-[0_0_0_1px_var(--color-ctp-peach)] transition-transform duration-150 ease-out active:scale-[0.99]"
            style={{ background: GOLD_GRADIENT, color: GOLD_INK }}
          >
            <div className="text-xs font-bold uppercase opacity-70">{t.project}</div>
            <div className="font-bold">{t.title}</div>
            <div className="text-xs opacity-70">#{t.id} · {ago(t.updated)}</div>
          </button>
        ))}
      </div>
      {(q.data ?? []).length === 0 && <p className="text-ctp-subtext0">No golden cards. Open a card and hit the 🎫 button.</p>}
    </div>
  );
}

export function AddedView() {
  const { data: me } = useMe();
  const { openCard } = useApp();
  const { data: projects = [] } = useProjects();
  const q = useQuery({
    queryKey: ["added-by-me", me?.id, projects.map((p) => p.id)],
    queryFn: async () => {
      const out: Item[] = [];
      await Promise.all(
        projects.map(async (p) => {
          try {
            (await api.projectTasks(p.id))
              .filter((t) => (t.created_by?.id ?? 0) === me?.id)
              .forEach((t) =>
                out.push({ id: t.id, title: t.title, project: p.title, pid: p.id, updated: t.updated, created: t.created, done: t.done, golden: t.is_favorite })
              );
          } catch { /* skip */ }
        })
      );
      return out.sort((a, b) => +new Date(b.created) - +new Date(a.created)).slice(0, 60);
    },
    enabled: projects.length > 0 && !!me,
  });
  return (
    <div>
      <h2 className="mb-3 text-ctp-subtext0">Added by you</h2>
      <ul className="grid gap-2">
        {(q.data ?? []).map((t) => (
          <li key={t.id}>
            <button onClick={() => openCard(t.id)} className="block w-full rounded-lg border border-ctp-surface1 bg-ctp-mantle p-2 text-left transition-[border-color,transform] duration-150 ease-out active:scale-[0.99] hover:border-ctp-sapphire">
              <b>{t.project}</b> — {t.title} <span className="text-xs text-ctp-subtext0">· {ago(t.created)}{t.done ? " · done" : ""}</span>
            </button>
          </li>
        ))}
      </ul>
      {(q.data ?? []).length === 0 && <p className="text-ctp-subtext0">Nothing added yet.</p>}
    </div>
  );
}
