import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { Markdown } from "../src/components/Markdown";
import { RichText } from "../src/components/RichText";

const doc = (html: string) => new JSDOM(html).window.document;
const renderMarkdown = (value: string) => renderToStaticMarkup(<Markdown value={value} />);

describe("security sanitization invariants", () => {
  it("strips overlay markup, form controls, and style/class attributes from RichText", () => {
    const html = renderToStaticMarkup(
      <RichText
        html={
          '<p class="fixed inset-0 z-50 bg-black" style="position:fixed">Hello</p>' +
          '<form><input type="text" value="x"><button>Click</button></form>'
        }
      />
    );
    const out = doc(html);

    expect(out.querySelector("input, button, form")).toBeNull();
    expect(out.querySelector('[class*="fixed"], [style]')).toBeNull();
    expect(html).not.toContain("fixed inset-0");
    expect(html).not.toContain("position:fixed");
    expect(out.body.textContent).toContain("Hello");
  });

  it("renders external Markdown images as hardened links instead of image beacons", () => {
    const out = doc(renderMarkdown("![tracker](https://example.com/pixel.png)"));
    const link = out.querySelector('a[href="https://example.com/pixel.png"]');

    expect(out.querySelector("img")).toBeNull();
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe("[Image: tracker]");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
