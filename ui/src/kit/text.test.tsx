import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SectionTitle, TextBlock } from "./text.tsx";

test("a section title has levels 2 to 4, an eyebrow look and a slot name of its own", () => {
  render(
    <>
      <SectionTitle id="s2">Section</SectionTitle>
      <SectionTitle id="s3" level={3}>
        Part
      </SectionTitle>
      <SectionTitle level={4}>Inside a card</SectionTitle>
      <SectionTitle level={3} eyebrow slot="map-stage-sub">
        Transitions
      </SectionTitle>
    </>,
  );
  const two = screen.getByRole("heading", { level: 2, name: "Section" });
  expect(two.id).toBe("s2");
  expect(two.getAttribute("data-slot")).toBe("section-title");
  const three = screen.getByRole("heading", { level: 3, name: "Part" });
  expect(three.getAttribute("data-slot")).toBe("section-title");
  const four = screen.getByRole("heading", { level: 4, name: "Inside a card" });
  expect(four.getAttribute("data-slot")).toBe("subsection-title");
  expect(four.className).toContain("heading-case");
  const eyebrow = screen.getByRole("heading", {
    level: 3,
    name: "Transitions",
  });
  expect(eyebrow.getAttribute("data-slot")).toBe("map-stage-sub");
  expect(eyebrow.className).toContain("uppercase");
});

test("a named text block that can scroll is a group the keyboard reaches", () => {
  render(
    <TextBlock mono label="Log of the check" height="short">
      {"line one\nline two"}
    </TextBlock>,
  );
  const block = screen.getByRole("group", { name: "Log of the check" });
  expect(block.tabIndex).toBe(0);
  expect(block.getAttribute("data-mono")).toBe("true");
  expect(block.className).toContain("font-mono");
  expect(block.className).toContain("max-h-(--ofs-text-block-height-short)");
});

test("a text block without a name, or one that never scrolls, does not take the focus", () => {
  const { container } = render(
    <>
      <TextBlock>{"plain words"}</TextBlock>
      <TextBlock label="All of it" height="none">
        {"never scrolls"}
      </TextBlock>
      <TextBlock height="tall">{"tall"}</TextBlock>
    </>,
  );
  const [plain, whole, tall] = [...container.querySelectorAll("pre")];
  expect(plain?.hasAttribute("tabindex")).toBe(false);
  expect(plain?.getAttribute("role")).toBeNull();
  expect(plain?.className).toContain("font-sans");
  expect(plain?.className).toContain("max-h-(--ofs-text-block-height)");
  expect(whole?.hasAttribute("tabindex")).toBe(false);
  expect(whole?.getAttribute("aria-label")).toBeNull();
  expect(whole?.className).toContain("max-h-none");
  expect(tall?.className).toContain("max-h-(--ofs-text-block-height-tall)");
});
