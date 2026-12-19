import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Badge } from "./badge.tsx";
import { CardTitle } from "./card.tsx";
import { SectionTitle, TextBlock, Verbatim, ViewTitle } from "./text.tsx";

test("data in a title is marked verbatim, so no theme's case reaches it", () => {
  render(
    <>
      <ViewTitle>
        Task <Verbatim>t-2s5u97</Verbatim>
      </ViewTitle>
      <ViewTitle verbatim>docs-site</ViewTitle>
      <SectionTitle id="v" verbatim>
        p-8760b27c-1
      </SectionTitle>
      <CardTitle id="c" verbatim>
        web-app
      </CardTitle>
      <CardTitle id="d">Words</CardTitle>
      <Badge mono>yes</Badge>
      <Badge>gate</Badge>
    </>,
  );
  const part = screen.getByText("t-2s5u97");
  expect(part.getAttribute("data-verbatim")).toBe("true");
  expect(part.className).toBe("verbatim");
  for (const text of ["docs-site", "p-8760b27c-1", "web-app", "yes"]) {
    const element = screen.getByText(text);
    expect(element.getAttribute("data-verbatim"), text).toBe("true");
    expect(element.className, text).toContain("verbatim");
  }
  expect(screen.getByText("Words").getAttribute("data-verbatim")).toBeNull();
  expect(screen.getByText("gate").getAttribute("data-verbatim")).toBeNull();
  expect(
    screen.getByRole("heading", { level: 1, name: "Task t-2s5u97" }).className,
  ).not.toContain("verbatim");
});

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
