/**
 * Which mark an agent and a model has, that nothing of it is read aloud, and that the one mark with
 * a colour of its own is seen on every theme. Its look: `test/browser/next/`.
 */
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { contrast } from "../theme/contrast.ts";
import { AgentBox, AgentMark, ModelMark } from "./agent-mark.tsx";

afterEach(cleanup);

/** The name of the mark, or the letters in its place; all of it hidden from a screen reader. */
function drawn(mark: ReactNode) {
  const { container } = render(mark);
  expect(
    container.firstElementChild?.getAttribute("aria-hidden"),
    "the words beside a mark name it",
  ).toBe("true");
  expect(container.textContent, "nor is it in copied text").toBe("");
  return (
    container.querySelector("[data-mark]")?.getAttribute("data-mark") ??
    container.querySelector("[data-letters]")?.getAttribute("data-letters")
  );
}

test("an agent has its own mark, and one without has two letters", () => {
  const said = [
    ["claude-code", "claude"],
    ["codex", "openai"],
    ["opencode", "opencode"],
    ["antigravity", "antigravity"],
    ["qwen-code", "qw"],
    ["Q", "q"],
  ] as const;
  for (const [adapter, mark] of said) {
    expect(drawn(<AgentMark adapter={adapter} />), adapter).toBe(mark);
    expect(drawn(<AgentBox adapter={adapter} />), adapter).toBe(mark);
  }
});

test("a model has its maker's mark where the agent or the id says who that is", () => {
  const said = [
    ["claude-code", "opus", "anthropic"],
    ["codex", "made-up-large", "openai"],
    ["opencode", "anthropic/claude-made-up", "anthropic"],
    ["opencode", "openai/gpt-made-up", "openai"],
    [undefined, "claude-made-up", "anthropic"],
    [undefined, "gpt-made-up", "openai"],
    ["opencode", "example/qwen-coder", "qw"],
    // Antigravity runs the models of two makers.
    ["antigravity", "claude-made-up", "anthropic"],
    ["antigravity", "gemini-made-up", "gemini"],
    ["opencode", "google/gemini-made-up", "gemini"],
    [undefined, "gemini-helium", "gemini"],
    // The words are in the id, and who made it is not said.
    ["opencode", "example/not-claude-code", "no"],
    [undefined, "opus", "op"],
  ] as const;
  for (const [adapter, model, mark] of said)
    expect(drawn(<ModelMark adapter={adapter} model={model} />), model).toBe(
      mark,
    );
});

test("OpenCode's name stands without its mark on a line that is lower than it", () => {
  const { container } = render(<AgentMark adapter="opencode" low />);
  expect(container.childElementCount).toBe(0);
  cleanup();
  expect(drawn(<AgentMark adapter="antigravity" low />)).toBe("antigravity");
});

const files = (mark: ReactNode) =>
  [...render(mark).container.querySelectorAll("img")].map((one) => [
    // The tests have the file in the address of the image, by an id that no other has.
    /clip0_\d+_\d+|antigravity(?=\.svg)/.exec(one.src)?.[0],
    one.dataset["on"],
    one.alt,
  ]);

test("the marks that are files are images from this server, with a file for light and one for dark where it has two", () => {
  expect(files(<AgentMark adapter="antigravity" />)).toEqual([
    ["antigravity", undefined, ""],
  ]);
  expect(files(<AgentMark adapter="opencode" />)).toEqual([
    ["clip0_1401_86274", "light", ""],
    ["clip0_1401_86283", "dark", ""],
  ]);
});

const token = (file: string) =>
  readFileSync(`src/styles/tokens/${file}`, "utf8");

test("Claude's colour has 3:1 on the card of every theme, light and dark", () => {
  const clay = (step: number) =>
    new RegExp(`--ofs-clay-${step}: (#[\\da-f]{6})`).exec(
      token("primitives.css"),
    )?.[1] ?? "";
  const cards = [
    ...token("themes.css").matchAll(
      /--ofs-surface-card: light-dark\(\s*(#[\da-f]{6}),\s*(#[\da-f]{6})\s*\)/g,
    ),
  ];
  expect(cards.length).toBeGreaterThan(8);
  for (const [, light = "", dark = ""] of cards) {
    expect(contrast(clay(600), light), light).toBeGreaterThanOrEqual(3);
    expect(contrast(clay(500), dark), dark).toBeGreaterThanOrEqual(3);
  }
  // The page's own theme, whose card is white in the light.
  expect(contrast(clay(500), "#ffffff")).toBeGreaterThanOrEqual(3);
});
