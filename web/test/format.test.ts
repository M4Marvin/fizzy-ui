import { describe, expect, it } from "vitest";
import { flipStep, parseSteps, stripSteps } from "../src/lib/format";

describe("step parser", () => {
  it("does not treat fenced checkbox lines as steps", () => {
    const md = "notes\n\n```md\n- [ ] not a step\n```\n\n- [ ] real step";
    expect(parseSteps(md).map((s) => s.text)).toEqual(["real step"]);
    expect(stripSteps(md)).toContain("- [ ] not a step");
  });

  it("handles CRLF and preserves the line ending when flipping", () => {
    const md = "a\r\n- [ ] step\r\nb";
    expect(parseSteps(md)).toHaveLength(1);
    expect(flipStep(md, 1)).toBe("a\r\n- [x] step\r\nb");
  });

  it("returns an empty body for a checklist-only description", () => {
    expect(stripSteps("- [ ] one\n- [x] two")).toBe("");
  });
});
