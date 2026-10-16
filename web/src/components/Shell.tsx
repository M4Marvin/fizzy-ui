import { useEffect, useMemo, useState } from "react";
import { Bell, ChevronDown, Home, Pin, Search, User, Plus } from "lucide-react";
import * as Collapsible from "@radix-ui/react-collapsible";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, type Notification } from "@/lib/api";
import { ago } from "@/lib/format";
import { getPins, useApp, type Pin as PinnedTask } from "@/lib/store";
import { useLabels, useNotifications, useProjects, useReadAllNotifications, useWorkspaceTasks } from "@/lib/queries";

function useCollapsedSections() {
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("fizzy-ui-menu-sections") || '{"views":true,"boards":true,"tags":true}');
    } catch {
      return { views: true, boards: true, tags: true };
    }
  });
  const toggle = (k: string) =>
    setOpen((o) => {
      const n = { ...o, [k]: !o[k] };
      localStorage.setItem("fizzy-ui-menu-sections", JSON.stringify(n));
      return n;
    });
  return { open, toggle };
}

export function Shell({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const { openCard, toast, setLabelFilter } = useApp();
  const { data: projects = [] } = useProjects();
  const { data: labels = [] } = useLabels();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuFilter, setMenuFilter] = useState("");
  const [pinsOpen, setPinsOpen] = useState(false);
  const [pins, setPins] = useState<PinnedTask[]>(getPins());
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const workspace = useWorkspaceTasks(projects, searchOpen);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const { data: notifs = [] } = useNotifications(true);
  const readAll = useReadAllNotifications();
  const { open: sections, toggle: toggleSection } = useCollapsedSections();

  useEffect(() => {
    if (pinsOpen) setPins(getPins());
  }, [pinsOpen]);

  // Pins live in localStorage; listen for in-app and cross-tab changes so the
  // footer badge reflects pinning/unpinning done inside the card dialog.
  useEffect(() => {
    const onPins = () => setPins(getPins());
    window.addEventListener("fizzy:pins", onPins);
    window.addEventListener("storage", onPins);
    return () => {
      window.removeEventListener("fizzy:pins", onPins);
      window.removeEventListener("storage", onPins);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
      if (typing) return;
      // Don't fire global shortcuts underneath an open dialog (card, add, menu).
      if (document.querySelector('[role="dialog"]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setMenuOpen(true);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "j") {
        e.preventDefault();
        setMenuOpen(true);
      } else if (k === "k") {
        e.preventDefault();
        if (!searchOpen) {
          setQuery("");
          setSearchOpen(true);
        } else {
          setSearchOpen(false);
        }
      } else if (k === "n" && !e.shiftKey) {
        e.preventDefault();
        setNotifsOpen((v) => !v);
      } else if (k === "p" && !e.shiftKey) {
        e.preventDefault();
        setPinsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  const hits = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    return (workspace.data ?? [])
      .filter((t) => (t.title + " " + (t.description || "")).toLowerCase().includes(q))
      .slice(0, 15);
  }, [query, workspace.data]);

  const unread = notifs.filter((n) => !n.read);
  const f = menuFilter.toLowerCase();
  const boards = projects.filter((p) => p.title.toLowerCase().includes(f));
  const tags = labels.filter((l) => l.title.toLowerCase().includes(f));
  const views: { label: string; hash: string; icon: string }[] = [
    { label: "Golden cards", hash: "#/golden", icon: "🎫" },
    { label: "Assigned to me", hash: "#/assigned", icon: "🙋" },
    { label: "Added by me", hash: "#/added", icon: "➕" },
  ].filter((v) => v.label.toLowerCase().includes(f));

  function hi(text: string, q: string): React.ReactNode {
    const query = q.toLowerCase().trim();
    if (!query) return text;
    const i = text.toLowerCase().indexOf(query);
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <mark className="rounded bg-ctp-yellow px-0.5 text-ctp-crust">{text.slice(i, i + query.length)}</mark>
        {text.slice(i + query.length)}
      </>
    );
  }

  const section = (key: string, heading: string, body: React.ReactNode) => (
    <Collapsible.Root open={!!sections[key]} onOpenChange={() => toggleSection(key)}>
      <Collapsible.Trigger className="flex w-full items-center gap-1.5 rounded-md px-1 py-1.5 text-xs font-bold uppercase tracking-wider text-ctp-subtext0 transition-colors duration-150 ease-out hover:bg-ctp-surface0 hover:text-ctp-text">
        <ChevronDown className={`h-4 w-4 transition-transform duration-200 ease-in-out ${sections[key] ? "" : "-rotate-90"}`} />
        {heading}
      </Collapsible.Trigger>
      <Collapsible.Content className="overflow-hidden data-[state=open]:animate-collapse-in data-[state=closed]:animate-collapse-out">
        <ul>{body}</ul>
      </Collapsible.Content>
    </Collapsible.Root>
  );

  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr_auto]">
      <header className="sticky top-0 z-20 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-ctp-surface1 bg-ctp-base/90 px-4 py-2 backdrop-blur">
        <nav>
          <Button variant="outline" className="rounded-full font-bold" onClick={() => { setMenuFilter(""); setMenuOpen(true); }}>
            <span className="text-lg text-ctp-yellow">※</span> Fizzy <kbd>J</kbd>
          </Button>
        </nav>
        <h1 className="truncate text-center text-xl font-extrabold">{title}</h1>
        <div className="flex justify-end gap-2">{actions}</div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-[1500px] px-4 pb-24 pt-4 lg:px-8">{children}</main>

      <footer className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2 bg-ctp-crust px-4 pb-[calc(0.45rem+env(safe-area-inset-bottom))] pt-2 text-ctp-text">
        <div className="relative" data-popover="pins">
          <Button variant="secondary" aria-label="Pinned cards" className="bg-ctp-surface0" onClick={() => setPinsOpen((v) => !v)}>
            <Pin /> <span className="hidden sm:inline">Pinned</span> <kbd className="hidden sm:inline">P</kbd> {pins.length > 0 && <span className="rounded-full bg-ctp-red px-2 text-xs text-ctp-crust">{pins.length}</span>}
          </Button>
          <div
            inert={!pinsOpen}
            aria-hidden={!pinsOpen}
            className={`absolute bottom-full left-0 mb-2 max-h-[55dvh] w-[min(24rem,90vw)] origin-bottom-left overflow-auto rounded-xl border border-ctp-surface1 bg-ctp-mantle p-2 shadow-2xl transition-[opacity,scale] duration-150 ease-out ${pinsOpen ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"}`}
          >
            {pins.length === 0 && <div className="p-2 text-sm text-ctp-subtext0">No pinned cards. Open a card and pin it.</div>}
            {pins.map((p) => (
              <button key={p.id} className="block w-full rounded-lg border-b border-ctp-surface1 p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => { setPinsOpen(false); openCard(p.id); }}>
                <div>{p.title}</div>
                <div className="text-xs text-ctp-subtext0">#{p.id} · {p.project}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="relative flex justify-center" data-popover="search">
          {!searchOpen ? (
            <Button variant="secondary" aria-label="Search cards" className="bg-ctp-surface0 px-6" onClick={() => { setQuery(""); setSearchOpen(true); }}>
              <Search /> <span className="hidden sm:inline">Search</span> <kbd className="hidden sm:inline">K</kbd>
            </Button>
          ) : (
            <div>
              <Input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setSearchOpen(false);
                  }
                  if (e.key === "Enter" && hits[0]) {
                    // Prevent Enter's default click activation: the card dialog
                    // mounts with focus on its close button while loading, and
                    // the default action would instantly close it again.
                    e.preventDefault();
                    setSearchOpen(false);
                    openCard(hits[0].id);
                  }
                }}
                placeholder="Search cards…"
                aria-label="Search cards"
                className="w-[min(34rem,80vw)] bg-ctp-surface0"
              />
              {query.trim() && (
                <div className="absolute bottom-full left-1/2 mb-2 max-h-[50dvh] w-[min(34rem,90vw)] origin-bottom -translate-x-1/2 animate-menu-in overflow-auto rounded-xl border border-ctp-surface1 bg-ctp-mantle shadow-2xl">
                  {hits.length === 0 && <div className="p-3 text-sm text-ctp-subtext0">No matches</div>}
                  {hits.map((t) => (
                    <button key={t.id} className="block w-full border-b border-ctp-surface1 p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => { setSearchOpen(false); openCard(t.id); }}>
                      <b>#{t.id}</b> {hi(t.title, query)} <span className="text-ctp-subtext0">· {t.project}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="relative flex justify-end" data-popover="notifs">
          <Button variant="secondary" aria-label="Notifications" className="bg-ctp-surface0" onClick={() => setNotifsOpen((v) => !v)}>
            <Bell /> <span className="hidden sm:inline">Notifications</span> <kbd className="hidden sm:inline">N</kbd> {unread.length > 0 && <span className="rounded-full bg-ctp-red px-2 text-xs text-ctp-crust">{unread.length}</span>}
          </Button>
          <div
            inert={!notifsOpen}
            aria-hidden={!notifsOpen}
            className={`absolute bottom-full right-0 mb-2 max-h-[55dvh] w-[min(24rem,90vw)] origin-bottom-right overflow-auto rounded-xl border border-ctp-surface1 bg-ctp-mantle p-2 shadow-2xl transition-[opacity,scale] duration-150 ease-out ${notifsOpen ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"}`}
          >
            {unread.length > 0 && (
              <button className="block w-full rounded-lg p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => readAll.mutate(undefined, { onError: () => toast("Failed", "error") })}>
                <div>Mark all read</div>
              </button>
            )}
            {notifs.slice(0, 20).map((n: Notification) => (
              <button key={n.id} className="block w-full rounded-lg border-b border-ctp-surface1 p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => n.task_id && (setNotifsOpen(false), openCard(n.task_id))}>
                <div>{n.title || "Notification"}</div>
                <div className="text-xs text-ctp-subtext0">{n.message} · {ago(n.created)}</div>
              </button>
            ))}
            {notifs.length === 0 && <div className="p-2 text-sm text-ctp-subtext0">All caught up.</div>}
          </div>
        </div>
      </footer>

      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="max-w-lg p-0">
          <div className="border-b border-ctp-surface1 p-3">
            <Input autoFocus placeholder="Jump to…" value={menuFilter} onChange={(e) => setMenuFilter(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-2 p-3">
            <Button variant="secondary" onClick={() => { setMenuOpen(false); location.hash = "#/"; }}><Home /> Home <kbd>1</kbd></Button>
            <Button variant="secondary" onClick={() => { setMenuOpen(false); location.hash = "#/assigned"; }}><User /> Assigned <kbd>2</kbd></Button>
            <Button variant="secondary" onClick={() => { setMenuOpen(false); location.hash = "#/added"; }}><Plus /> Added <kbd>3</kbd></Button>
          </div>
          <div className="max-h-[40dvh] overflow-auto px-3 pb-3">
            {section("views", "Views", (
              <>
                {views.map((v) => (
                  <li key={v.hash}>
                    <button className="flex w-full items-center gap-2 rounded-md p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => { setMenuOpen(false); location.hash = v.hash; }}>
                      {v.icon} {v.label}
                    </button>
                  </li>
                ))}
                {views.length === 0 && <li className="p-2 text-sm text-ctp-subtext0">No matches</li>}
              </>
            ))}
            {section("boards", "Boards", (
              <>
                {boards.map((p) => (
                  <li key={p.id}>
                    <button className="flex w-full items-center gap-2 rounded-md p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => { setMenuOpen(false); location.hash = `#/board/${p.id}` }}>
                      📋 {p.title}
                    </button>
                  </li>
                ))}
                {boards.length === 0 && <li className="p-2 text-sm text-ctp-subtext0">No matches</li>}
              </>
            ))}
            {section("tags", "Tags", (
              <>
                {tags.map((l) => (
                  <li key={l.id}>
                    <button className="flex w-full items-center gap-2 rounded-md p-2 text-left transition-colors duration-150 ease-out hover:bg-ctp-surface0" onClick={() => { setMenuOpen(false); setLabelFilter(l.id); toast(`Filtering by #${l.title}`); }}>
                      🏷 {l.title}
                    </button>
                  </li>
                ))}
                {tags.length === 0 && <li className="p-2 text-sm text-ctp-subtext0">No matches</li>}
              </>
            ))}
          </div>
          <div className="flex items-center justify-center gap-2 border-t border-ctp-surface1 p-3 text-center text-xs text-ctp-subtext0">
            kanban, as it should be · backed by Vikunja
            <button
              type="button"
              className="cursor-pointer underline underline-offset-2 outline-none transition-colors duration-150 ease-out hover:text-ctp-text focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                // Kill the server-side session (which also clears the refresh
                // cookie) and drop the local token; the UI flips immediately.
                void api.logout();
                setMenuOpen(false);
                window.dispatchEvent(new Event("fizzy:unauthorized"));
              }}
            >
              Sign out
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
