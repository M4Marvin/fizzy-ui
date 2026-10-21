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
  a({ node, href, children, ...props }) {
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
  img({ node, src, alt, ...props }) {
    if (!src) return alt ? <span className="typeset-alt">{alt}</span> : null;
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
  table({ node, ...props }) {
    return (
      <div className="typeset-scroll" role="group" aria-label="Table" tabIndex={0} data-md-scroll="">
        <table {...props} />
      </div>
    );
  },
  pre({ node, ...props }) {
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
