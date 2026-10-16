import { useEffect, useMemo, useState } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { AppProvider, useApp } from "@/lib/store";
import { queryClient, useMe, useProjects, useWorkspaceTasks } from "@/lib/queries";
import { ApiError } from "@/lib/api";
import { Login } from "@/components/Login";
import { Shell } from "@/components/Shell";
import { AddedView, GoldenView, Home } from "@/components/Home";
import { Board } from "@/components/Board";
import { CardDialog } from "@/components/CardDialog";
import { Button } from "@/components/ui/button";

type Route = { name: "home" } | { name: "board"; pid: number } | { name: "assigned" } | { name: "added" } | { name: "golden" };

function parseHash(): Route {
  const h = location.hash || "#/";
  const m = h.match(/^#\/board\/(\d+)/);
  if (m) return { name: "board", pid: +m[1] };
  if (h.startsWith("#/assigned")) return { name: "assigned" };
  if (h.startsWith("#/added")) return { name: "added" };
  if (h.startsWith("#/golden")) return { name: "golden" };
  return { name: "home" };
}

function Assigned() {
  const { data: me } = useMe();
  const { data: projects = [] } = useProjects();
  const { openCard } = useApp();
  const workspace = useWorkspaceTasks(projects, !!me);
  const rows = useMemo(
    () =>
      (workspace.data ?? [])
        .filter((t) => !t.done && (t.assignees || []).some((a) => a.id === me?.id))
        .map((t) => ({ id: t.id, title: t.title, project: t.project })),
    [workspace.data, me?.id]
  );
  return (
    <div>
      <h2 className="mb-2 text-ctp-subtext0">Assigned to you</h2>
      <ul className="grid gap-2">
        {rows.map((t) => (
          <li key={t.id}>
            <button onClick={() => openCard(t.id)} className="block w-full rounded-lg border border-ctp-surface1 bg-ctp-mantle p-2 text-left transition-[border-color,transform] duration-150 ease-out active:scale-[0.99] hover:border-ctp-sapphire">
              <b>{t.project}</b> — {t.title}
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="text-ctp-subtext0">Nothing assigned.</li>}
      </ul>
    </div>
  );
}

function Inner() {
  const { openCard, cardId, toasts, dismissToast } = useApp();
  const meQuery = useMe();
  const [route, setRoute] = useState<Route>(parseHash);
  const [title, setTitle] = useState("Home");

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      setTitle("Home");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      // The API could not renew the session (the refresh cookie is gone or
      // expired) and cleared the token. Stop every in-flight request and drop
      // the cached identity. Invalidating/refetching here would loop: the
      // refetch would 401 and dispatch this event again.
      queryClient.cancelQueries();
      queryClient.setQueryData(["me"], null);
    };
    window.addEventListener("fizzy:unauthorized", onUnauthorized);
    return () => window.removeEventListener("fizzy:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    if (!cardId) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key.toLowerCase() === "escape") openCard(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cardId, openCard]);

  if (meQuery.isLoading) return <p className="p-8 text-ctp-subtext0">Loading…</p>;
  // Only an actual 401 (or the signed-out marker set by the unauthorized
  // handler) means the session is over. Anything else — offline, a 5xx — must
  // not be mistaken for "logged out" and throw the user back to the gate. If a
  // failed background refetch left usable cached data, keep showing the app.
  const sessionGone =
    meQuery.data === null || (meQuery.isError && meQuery.error instanceof ApiError && meQuery.error.code === 401);
  if (!sessionGone && meQuery.isError && !meQuery.data) {
    return (
      <div role="alert" className="mx-auto mt-[15dvh] max-w-md p-6 text-center">
        <h1 className="mb-2 text-2xl font-extrabold">Can’t reach Fizzy</h1>
        <p className="mb-4 text-sm text-ctp-subtext0">
          {meQuery.error instanceof Error ? meQuery.error.message : "The server did not respond."}
        </p>
        <Button onClick={() => meQuery.refetch()}>Try again</Button>
      </div>
    );
  }
  if (!meQuery.data) {
    return <Login onDone={() => queryClient.invalidateQueries({ queryKey: ["me"] })} />;
  }

  const goBoard = (pid: number) => {
    location.hash = `#/board/${pid}`;
  };

  return (
    <Shell
      title={
        route.name === "board" ? title || "Board"
        : route.name === "assigned" ? "Assigned"
        : route.name === "added" ? "Added"
        : route.name === "golden" ? "Golden" : "Home"
      }
      actions={
        route.name !== "board" ? (
          <>
            <Button variant="outline" aria-label="Add a card" onClick={() => window.dispatchEvent(new Event("fizzy:add-card"))}>
              <Plus /> <span className="hidden sm:inline">Add a card</span> <kbd className="hidden sm:inline">C</kbd>
            </Button>
            <Button aria-label="Add a board" onClick={() => window.dispatchEvent(new Event("fizzy:add-board"))}>
              <LayoutDashboard /> <span className="hidden sm:inline">Add a board</span> <kbd className="hidden sm:inline">B</kbd>
            </Button>
          </>
        ) : (
          <Button variant="outline" aria-label="Add a card" onClick={() => window.dispatchEvent(new Event("fizzy:add-card"))}>
            <Plus /> <span className="hidden sm:inline">Add a card</span> <kbd className="hidden sm:inline">C</kbd>
          </Button>
        )
      }
    >
      {route.name === "home" && <Home onBoard={goBoard} />}
      {route.name === "board" && <Board pid={route.pid} onTitle={setTitle} />}
      {route.name === "assigned" && <Assigned />}
      {route.name === "added" && <AddedView />}
      {route.name === "golden" && <GoldenView />}
      <CardDialog />
      {toasts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          data-toast-root
          className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4"
        >
          {toasts.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => dismissToast(t.id)}
              className={`pointer-events-auto max-w-full cursor-pointer rounded-lg px-4 py-2 text-left text-sm shadow-xl ${
                t.leaving ? "animate-toast-out" : "animate-toast-in"
              } ${
                t.kind === "error"
                  ? "border border-ctp-red/60 bg-ctp-red/20 text-ctp-red"
                  : "bg-ctp-crust text-ctp-text"
              }`}
            >
              {t.msg}
            </button>
          ))}
        </div>
      )}
    </Shell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Inner />
    </AppProvider>
  );
}
