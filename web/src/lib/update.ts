/**
 * A tab can stay open for days and an SPA never navigates, so it keeps running
 * whatever bundle it loaded. Poll the shell and reload when the deployed entry
 * script changes, instead of leaving stale code to hit the 401 path.
 */
const CHECK_MS = 5 * 60_000;

/** Fired instead of reloading while the user has unsaved work on screen. */
export const UPDATE_AVAILABLE_EVENT = "fizzy:update-available";

function entryScript(doc: Document): string | null {
  const src = doc.querySelector<HTMLScriptElement>('script[type="module"]')?.getAttribute("src");
  return src ? new URL(src, location.href).pathname : null;
}

/** A dialog is open or the user is typing: a reload would throw that work away. */
function busyEditing(): boolean {
  if (document.querySelector('[role="dialog"]')) return true;
  const el = document.activeElement;
  if (el instanceof HTMLElement) {
    if (el.isContentEditable) return true;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  }
  return false;
}

export function watchForNewBuild() {
  if (!import.meta.env.PROD) return;
  const current = entryScript(document);
  if (!current) return;
  let notified = false;

  const check = async () => {
    // Don't throw away half-typed input for a background update.
    if (document.visibilityState !== "visible") return;
    try {
      const html = await fetch("/", { cache: "no-store" }).then((r) => r.text());
      const next = entryScript(new DOMParser().parseFromString(html, "text/html"));
      if (!next || next === current) return;
      if (busyEditing()) {
        // Let the UI offer a non-destructive reload instead of yanking the page.
        if (!notified) {
          notified = true;
          window.dispatchEvent(new CustomEvent(UPDATE_AVAILABLE_EVENT));
        }
        return;
      }
      location.reload();
    } catch {
      // Offline or a failed check: keep the build we have.
    }
  };

  window.setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", check);
}
