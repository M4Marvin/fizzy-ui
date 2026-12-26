import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

const REMARK_PLUGINS = [remarkGfm, remarkBreaks];

const COMPONENTS: Components = {
  // The dialog title is an h2. Keep markdown headings below it and out of the
  // app's uppercase micro-label style.
  h1: "h3",
  h2: "h4",
  h3: "h5",
  h4: "h5",
  h5: "h5",
  h6: "h5",
  a({ node: _node, href, children, ...props }) {
    if (!href) return <span {...props}>{children}</span>;
    const external = /^(https?:)?\/\//i.test(href);
    return (
      <a
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        {...props}
      >
        {children}
      </a>
    );
  },
  img({ node: _node, src, alt, ...props }) {
    if (!src || /^data:/i.test(src)) return alt ? <span className="typeset-alt">{alt}</span> : null;
    // Remote images would fire a third-party request on render (a beacon).
    // Render them as a plain link instead of loading the image.
    if (/^(https?:)?\/\//i.test(src)) {
      return (
        <a href={src} target="_blank" rel="noopener noreferrer">
          {alt ? `[Image: ${alt}]` : "[Image]"}
        </a>
      );
    }
    return (
      <img
        src={src}
        alt={alt ?? ""}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        {...props}
      />
    );
  },
  table({ node: _node, ...props }) {
    return (
      <div className="typeset-scroll" role="group" aria-label="Table" tabIndex={0} data-md-scroll="">
        <table {...props} />
      </div>
    );
  },
  pre({ node: _node, ...props }) {
    return <pre role="group" aria-label="Code block" tabIndex={0} data-md-scroll="" {...props} />;
  },
};

export type MarkdownProps = {
  value?: string | null;
  className?: string;
};

export const Markdown = memo(function Markdown({ value, className }: MarkdownProps) {
  const text = value ?? "";
  if (!text.trim()) return null;
  return (
    <div className={cn("typeset", className ?? "typeset-card")} dir="auto">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
