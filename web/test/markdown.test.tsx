import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { Markdown } from "../src/components/Markdown";
import { RichOrMarkdown, RichText, looksLikeHtml } from "../src/components/RichText";

const render = (value: string) => renderToStaticMarkup(<Markdown value={value} />);
const doc = (html: string) => new JSDOM(html).window.document;

describe("markdown renderer", () => {
  it("linkifies bare URLs and hardens external links", () => {
    const out = doc(render("see https://example.com"));
    const a = out.querySelector('a[href="https://example.com"]');
    expect(a).not.toBeNull();
    expect(a?.getAttribute("target")).toBe("_blank");
    expect(a?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("renders GFM task lists with the classes Typeset styles", () => {
    const out = doc(render("- [ ] one\n- [x] two"));
    expect(out.querySelector("ul.contains-task-list")).not.toBeNull();
    expect(out.querySelectorAll("li.task-list-item")).toHaveLength(2);
    expect(out.querySelector("input[type=checkbox]")?.hasAttribute("disabled")).toBe(true);
  });

  it("keeps single newlines visible", () => {
    expect(render("line one\nline two")).toContain("<br");
  });

  it("escapes raw HTML", () => {
    const html = render("<script>alert(1)</script>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("drops javascript: links", () => {
    const html = render("[x](javascript:alert(1))");
    expect(doc(html).querySelector("a[href]")).toBeNull();
    expect(html).not.toContain("javascript:");
  });

  it("does not render data: images and keeps the alt text", () => {
    const out = doc(render("![alt](data:image/png;base64,AA)"));
    expect(out.querySelector("img")).toBeNull();
    expect(out.body.textContent).toContain("alt");
  });

  it("wraps tables for horizontal scrolling", () => {
    const out = doc(render("| a | b |\n| - | - |\n| 1 | 2 |"));
    expect(out.querySelector(".typeset-scroll table")).not.toBeNull();
  });

  it("demotes headings under the dialog title", () => {
    const out = doc(render("# Title\n\n## Sub"));
    expect(out.querySelector("h1, h2")).toBeNull();
    expect(out.querySelector("h3")?.textContent).toBe("Title");
    expect(out.querySelector("h4")?.textContent).toBe("Sub");
  });

  it("uses the Typeset card preset by default", () => {
    expect(render("hello")).toContain('class="typeset typeset-card"');
  });
});

describe("html fallback", () => {
  it("detects HTML only when it starts with a block tag", () => {
    expect(looksLikeHtml("<p>Hello</p>")).toBe(true);
    expect(looksLikeHtml("# Heading")).toBe(false);
    expect(looksLikeHtml("```\n<p>code</p>\n```")).toBe(false);
  });

  it("sanitizes scripts, event handlers and iframes", () => {
    const html = renderToStaticMarkup(
      <RichText
        html={
          '<p>Hello <script>alert(1)</script><img src="x" onerror="alert(1)"><iframe src="https://evil.example"></iframe><style>body{display:none}</style></p>'
        }
      />
    );
    const out = doc(html);
    expect(out.querySelector("script, iframe, style")).toBeNull();
    expect(out.body.textContent).not.toContain("display:none");
    expect(out.querySelector("img")?.hasAttribute("onerror")).toBe(false);
    expect(out.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    expect(out.querySelector("img")?.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("hardens links and rejects javascript: destinations", () => {
    const html = renderToStaticMarkup(
      <RichText html={'<p><a href="https://example.com">ok</a><a href="javascript:alert(1)">bad</a></p>'} />
    );
    const out = doc(html);
    const link = out.querySelector('a[href="https://example.com"]');
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(out.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it("does not preserve user-controlled ids and removes data: images", () => {
    const html = renderToStaticMarkup(
      <RichText html={'<div id="location"><img src="data:image/png;base64,AA" alt="x"></div>'} />
    );
    const out = doc(html);
    expect(out.querySelector("#location")).toBeNull();
    expect(out.querySelector("div")?.id).not.toBe("location");
    expect(out.querySelector("img")).toBeNull();
  });

  it("routes HTML content to the sanitized renderer", () => {
    const html = renderToStaticMarkup(<RichOrMarkdown value="<p>Hello <strong>HTML</strong></p>" />);
    expect(html).toContain("typeset");
    expect(html).toContain("<strong>HTML</strong>");
  });
});
