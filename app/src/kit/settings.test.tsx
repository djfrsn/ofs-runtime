/**
 * What the parts of a page of settings do and say, without a browser: the way to each section,
 * the controls that are off, and the cards of the themes. Their look: `test/browser/next/`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  NOT_BUILT,
  OffSelect,
  SettingOptions,
  Settings,
  SettingsSection,
  SettingStepper,
  SettingSwitch,
} from "./settings.tsx";
import { type ThemeCard, ThemeCards } from "./theme-cards.tsx";

test("the way to each section is a list of links, the one that is shown alone marked", () => {
  render(
    <Settings
      navTitle="In App"
      nav={[
        {
          label: "Appearance",
          to: "/shop/settings/app/appearance",
          current: true,
        },
        { label: "About", to: "/shop/settings/app/about" },
      ]}
    >
      <SettingsSection title="Appearance" lead="How this app looks." />
    </Settings>,
  );
  const nav = screen.getByRole("navigation", { name: "In App" });
  const links = [...nav.querySelectorAll("a")];
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/shop/settings/app/appearance",
    "/shop/settings/app/about",
  ]);
  expect(links.map((link) => link.getAttribute("aria-current"))).toEqual([
    "true",
    null,
  ]);
  expect(screen.getByRole("region", { name: "Appearance" }).textContent).toBe(
    "AppearanceHow this app looks.",
  );
});

const button = (name: string) => screen.getByRole("button", { name });

const WAYS = [
  { value: "worktree", label: "Working tree", detail: "As it is." },
  { value: "branch", label: "Branch", detail: "As committed." },
];

test("a control that is off shows what is so, takes the focus, says why, and answers no press", async () => {
  vi.useFakeTimers();
  const changed = vi.fn();
  render(
    <>
      <SettingSwitch
        on
        off={NOT_BUILT}
        about="Queue while offline"
        onChange={changed}
      />
      <SettingSwitch on={false} off={NOT_BUILT} about="Notify" />
      <OffSelect value="30 min" about="Silence" />
      <SettingStepper
        value={3}
        about="Tasks at once"
        least="At least one"
        off={NOT_BUILT}
        onChange={changed}
      />
      <SettingOptions
        legend="Read from"
        chosen="branch"
        off={NOT_BUILT}
        onChoose={changed}
        options={WAYS}
      />
    </>,
  );
  const on = screen.getByRole("switch", { name: "Queue while offline" });
  expect(on.getAttribute("aria-checked")).toBe("true");
  expect(
    screen.getByRole("switch", { name: "Notify" }).getAttribute("aria-checked"),
  ).toBe("false");
  expect(
    screen.getByRole("radio", { name: /^Branch/ }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(screen.getByRole("group", { name: "Tasks at once" }).textContent).toBe(
    "3",
  );
  const controls = [
    on,
    screen.getByRole("button", { name: /30 min/ }),
    screen.getByRole("button", { name: "One more" }),
    screen.getByRole("radio", { name: /^Working tree/ }),
  ];
  for (const control of controls) {
    // Off for a screen reader, and still reached by the keyboard: a disabled one would not be.
    expect(control.getAttribute("aria-disabled")).toBe("true");
    expect(control).toHaveProperty("disabled", false);
    fireEvent.click(control);
    act(() => control.focus());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
    act(() => control.blur());
    await act(() => vi.advanceTimersByTimeAsync(1000));
  }
  expect(changed).not.toHaveBeenCalled();
  vi.useRealTimers();
});

test("a switch, a stepper and cards say what they shall be, and a stepper takes one step at a time", () => {
  const said: (string | number | boolean)[] = [];
  const say = (what: string | number | boolean) => void said.push(what);
  const drawn = (value: number, busy = false) => (
    <>
      <SettingSwitch on={false} about="Notify" onChange={say} />
      <SettingStepper
        value={value}
        about="Tasks at once"
        least="At least one"
        busy={busy}
        onChange={say}
      />
      <SettingOptions
        legend="Read from"
        chosen="worktree"
        options={WAYS}
        onChoose={say}
      />
    </>
  );
  const { rerender } = render(drawn(2));
  fireEvent.click(screen.getByRole("switch", { name: "Notify" }));
  fireEvent.click(button("One more"));
  fireEvent.click(button("One fewer"));
  expect(said.splice(0)).toEqual([true, 3, 1]);
  // The last step has no answer yet: the number is not known to step from.
  rerender(drawn(2, true));
  fireEvent.click(button("One more"));
  expect(said).toEqual([]);
  // There is none under one.
  rerender(drawn(1));
  expect(button("One fewer").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button("One fewer"));
  expect(said).toEqual([]);
  // An arrow goes to the next card and chooses it, round the end too.
  const first = screen.getByRole("radio", { name: /^Working tree/ });
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(document.activeElement?.textContent).toMatch(/^Branch/);
  fireEvent.click(first);
  expect(said).toEqual(["branch", "worktree"]);
});

const CARDS: readonly ThemeCard[] = [
  { id: "default", name: "Default", note: "Quiet greys", preview: "own" },
  {
    id: "harbor",
    name: "Harbor",
    note: "Blue-grey",
    preview: { theme: "harbor" },
  },
  {
    id: "later",
    name: "Later",
    note: "Not yet",
    preview: { file: "Not made yet" },
    off: "Not built yet",
  },
  {
    id: "custom",
    name: "Harvest",
    note: "Your file",
    preview: { file: "theme.css" },
  },
];

test("a theme is chosen by its card; one that is off is not, and says why", () => {
  const chosen: string[] = [];
  render(
    <ThemeCards
      label="Colour theme"
      cards={CARDS}
      value="default"
      onChange={(id) => chosen.push(id)}
    />,
  );
  const group = screen.getByRole("group", { name: "Colour theme" });
  const radios = [...group.querySelectorAll("input")];
  expect(radios.map((radio) => radio.checked)).toEqual([
    true,
    false,
    false,
    false,
  ]);
  expect(
    screen.getByRole("radio", { name: "Later Not yet : Not built yet" }),
  ).toBe(radios[2]);
  expect(radios[2]?.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: /^Later/ }));
  expect(chosen).toEqual([]);
  fireEvent.click(screen.getByRole("radio", { name: /^Harvest/ }));
  fireEvent.click(screen.getByRole("radio", { name: /^Harbor/ }));
  expect(chosen).toEqual(["custom", "harbor"]);
  // A built-in theme is drawn in its own colours: each half carries the theme, the default's none.
  const halves = [...group.querySelectorAll(".ofs-theme-half")];
  expect(halves.map((half) => half.getAttribute("data-theme"))).toEqual([
    null,
    null,
    "harbor",
    "harbor",
  ]);
});

/** The declarations of `--ofs-<name>` in a stylesheet, by name, their spaces as one. */
function declared(file: string): Map<string, string> {
  const css = readFileSync(join("src", "styles", "tokens", file), "utf8");
  return new Map(
    [...css.matchAll(/--ofs-([\w-]+):\s*([^;]+);/g)].map((found) => [
      found[1] ?? "",
      (found[2] ?? "")
        .replaceAll(/\s+/g, " ")
        .replaceAll(/\( | \)/g, (bracket) => bracket.trim()),
    ]),
  );
}

test("the drawing of the page's own theme has the colours of the page's own theme", () => {
  const own = [...declared(join("parts", "theme-cards.css"))].filter(([name]) =>
    name.startsWith("theme-own-"),
  );
  const semantic = declared("semantic.css");
  expect(own.map(([name]) => name)).toEqual([
    "theme-own-surface-sidebar",
    "theme-own-surface-card",
    "theme-own-line-hairline",
    "theme-own-ink-900",
    "theme-own-surface-ink",
  ]);
  for (const [name, value] of own)
    expect(value, name).toBe(semantic.get(name.replace("theme-own-", "")));
});
