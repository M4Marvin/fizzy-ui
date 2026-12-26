import DOMPurify from "dompurify";
import { memo, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/Markdown";

/**
 * Vikunja's WYSIWYG stores descriptions/comments as HTML. The app writes
 * markdown, so detect the HTML case conservatively: TipTap output starts with
 * a block tag. This avoids treating a code sample that merely contains `<p>`
 * as an HTML document.
 */
const HTML_START = /^\s*<(p|div|ul|ol|li|h[1-6]|blockquote|pre|table|hr|img|figure)\b[^>]*>/i;

// oxlint-disable-next-line react/only-export-components -- shared with tests
export function looksLikeHtml(value: string): boolean {
  return HTML_START.test(value);
}

const PURIFY_CONFIG = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    "style",
    "iframe",
    "form",
    "base",
    "object",
    "embed",
    "link",
    "meta",
    "input",
    "button",
    "select",
    "textarea",
  ],
  FORBID_ATTR: ["style", "class"],
  // Prefix id/name so raw HTML cannot clobber DOM globals. This is the
  // DOMPurify equivalent of rehype-sanitize's clobberPrefix.
  SANITIZE_NAMED_PROPS: true,
};

/**
 * DOMPurify is the trust boundary. After sanitizing, harden the remaining
 * links/images and strip data: image sources (CSP also excludes them).
 */
function cleanHtml(html: string): string {
  const safe = DOMPurify.sanitize(html, PURIFY_CONFIG);
  const doc = new DOMParser().parseFromString(safe, "text/html");

  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") || "";
    if (/^(https?:)?\/\//i.test(href)) {
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
    }
  }

  for (const img of doc.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (!src || /^data:/i.test(src)) {
      img.remove();
      continue;
    }
    img.setAttribute("loading", "lazy");
    img.setAttribute("decoding", "async");
    img.setAttribute("referrerpolicy", "no-referrer");
  }

  return doc.body.innerHTML;
}

export type RichTextProps = {
  html: string;
  className?: string;
};

export const RichText = memo(function RichText({ html, className }: RichTextProps) {
  const clean = useMemo(() => cleanHtml(html), [html]);
  if (!clean.trim()) return null;
  return (
    <div
      className={cn("typeset", className ?? "typeset-card")}
      dir="auto"
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
});

export type RichOrMarkdownProps = {
  value?: string | null;
  className?: string;
};

/** Markdown for app-authored cards, sanitized HTML for Vikunja-authored ones. */
export function RichOrMarkdown({ value, className }: RichOrMarkdownProps) {
  const text = value ?? "";
  if (!text.trim()) return null;
  return looksLikeHtml(text) ? (
    <RichText html={text} className={className} />
  ) : (
    <Markdown value={text} className={className} />
  );
}
