import { lazy, Suspense, useEffect, useRef } from "react";
import { AppProvider, useApp } from "@/lib/store";
import { queryClient, useMe } from "@/lib/queries";
import { ApiError } from "@/lib/api";
import { Login } from "@/components/Login";
import { AddBoardDialog, AddCardDialog } from "@/components/AddDialogs";
import { UPDATE_AVAILABLE_EVENT } from "@/lib/update";
import { Button } from "@/components/ui/button";
import KanbanWorkspace from "@/layouts/KanbanWorkspace";
import { useWorkspaceController } from "@/layouts/useWorkspaceController";

const CardDialog = lazy(() => import("./components/CardDialog"));

function ToastTray() {
  const { toasts, dismissToast, pauseToast, resumeToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div
      data-toast-root
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => {
        const action = t.action;
        return (
          <div
            key={t.id}
            onMouseEnter={() => pauseToast(t.id)}
            onMouseLeave={() => resumeToast(t.id)}
            onFocus={() => pauseToast(t.id)}
            onBlur={() => resumeToast(t.id)}
            className={`pointer-events-auto flex max-w-full items-center gap-2 rounded-lg px-4 py-2 text-sm shadow-xl ${
              t.leaving ? "animate-toast-out" : "animate-toast-in"
            } ${t.kind === "error" ? "border border-ctp-red/60 bg-ctp-red/20 text-ctp-red" : "bg-ctp-crust text-ctp-text"}`}
          >
            <span role="status" aria-live="polite">
              {t.text || t.msg}
            </span>
            {action && (
              <button
                type="button"
                className="cursor-pointer rounded px-2 py-0.5 font-bold underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  action.onClick();
                  dismissToast(t.id);
                }}
              >
                {action.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              className="cursor-pointer rounded px-1 opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => dismissToast(t.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Workspace() {
  const ctrl = useWorkspaceController();

  return (
    <>
      <KanbanWorkspace ctrl={ctrl} />
      {ctrl.activeCardId !== null && (
        <Suspense fallback={null}>
          <CardDialog />
        </Suspense>
      )}
      <AddCardDialog
        open={ctrl.addCardOpen}
        onOpenChange={(v) => {
          if (!v) ctrl.closeAddCard();
        }}
        projectId={ctrl.addCardProjectId}
        bucketId={ctrl.addCardBucketId}
        onDone={() => {}}
      />
      <AddBoardDialog
        open={ctrl.addBoardOpen}
        onOpenChange={(v) => {
          if (!v) ctrl.closeAddBoard();
        }}
        onDone={(pid) => ctrl.finishAddBoard(pid)}
      />
      <ToastTray />
    </>
  );
}

function Inner() {
  const meQuery = useMe();
  const { toast } = useApp();
  const updateNotified = useRef(false);

  useEffect(() => {
    const onUpdate = () => {
      if (updateNotified.current) return;
      updateNotified.current = true;
      toast("A new version is available.", {
        duration: 600000,
        action: { label: "Reload", onClick: () => location.reload() },
      });
    };
    window.addEventListener(UPDATE_AVAILABLE_EVENT, onUpdate);
    return () => window.removeEventListener(UPDATE_AVAILABLE_EVENT, onUpdate);
  }, [toast]);

  // Automated hierarchy checks strip color with this class on the root.
  useEffect(() => {
    const on = new URLSearchParams(location.search).get("grayscale") === "1";
    document.documentElement.classList.toggle("grayscale-audit", on);
    return () => document.documentElement.classList.remove("grayscale-audit");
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

  return <Workspace />;
}

export default function App() {
  return (
    <AppProvider>
      <Inner />
    </AppProvider>
  );
}
