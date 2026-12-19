import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { STROKE } from "./icon-stroke.ts";
import { ICON_NAMES, Icon, IconFrame } from "./icons.tsx";

test("every named icon draws something, in the kit's hidden frame, named in data-icon", () => {
  const { container } = render(
    <>
      {ICON_NAMES.map((name) => (
        <Icon key={name} name={name} />
      ))}
    </>,
  );
  const frames = [...container.querySelectorAll("svg")];
  expect(frames).toHaveLength(ICON_NAMES.length);
  for (const frame of frames) {
    expect(frame.getAttribute("aria-hidden")).toBe("true");
    expect(frame.getAttribute("data-slot")).toBe("icon");
    expect(frame.children.length).toBeGreaterThan(0);
  }
  expect(frames.map((frame) => frame.getAttribute("data-icon"))).toEqual(
    ICON_NAMES,
  );
});

test("the views' own drawings are names of the kit now", () => {
  const names = new Set<string>(ICON_NAMES);
  for (const name of [
    "turn",
    "check-ran",
    "shield",
    "edge",
    "gate",
    "person",
    "output",
    "commit",
    "session",
    "error",
    "score",
    "proof",
    "stage",
    "runtime",
    "unknown",
    "link",
    "kickback",
    "code",
    "zoom-in",
    "zoom-out",
    "fit",
    "ring-half",
    "disc-tick",
    "ring-slash",
    "square-cross",
    "ring-dashed",
    "diamond-outline",
    "ring-tick",
    "triangle-bar",
  ]) {
    expect(names.has(name), name).toBe(true);
  }
});

test("a view draws a symbol of its own in the kit's frame", () => {
  const { container } = render(
    <IconFrame name="own" size={20}>
      <path d="M2 2h12" {...STROKE} />
    </IconFrame>,
  );
  const svg = container.querySelector("svg");
  expect(svg?.getAttribute("data-icon")).toBe("own");
  expect(svg?.getAttribute("width")).toBe("20");
  expect(svg?.querySelector("path")?.getAttribute("stroke")).toBe(
    "currentColor",
  );
});
