import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../app.tsx";
import { fakeServices, json, memoryThemeStore } from "../testing/fakes.ts";
import {
  BUILT_IN_LIST,
  chooseTheme,
  type ThemeList,
  themeDescription,
  themeFromAddress,
} from "./themes.ts";

const WITH_CUSTOM: ThemeList = {
  themes: [...BUILT_IN_LIST.themes, { id: "custom", label: "Square amber" }],
  default: "custom",
};

test("a theme from the command line is the default: after the address and the stored choice", () => {
  const store = memoryThemeStore();
  expect(chooseTheme("", store, WITH_CUSTOM)).toBe("custom");
  store.write("soft");
  expect(chooseTheme("", store, WITH_CUSTOM)).toBe("soft");
  expect(chooseTheme("?theme=terminal", store, WITH_CUSTOM)).toBe("terminal");
  expect(chooseTheme("?theme=custom", store, WITH_CUSTOM)).toBe("custom");
  store.write("custom");
  expect(chooseTheme("", store, WITH_CUSTOM)).toBe("custom");
  // Without one, the stored choice and the default are as before.
  store.write("soft");
  expect(chooseTheme("", store, BUILT_IN_LIST)).toBe("soft");
});

test("custom is no theme when the server gave none: from the address or from storage", () => {
  const store = memoryThemeStore();
  store.write("custom");
  expect(themeFromAddress("?theme=custom")).toBeNull();
  expect(chooseTheme("?theme=custom", store, BUILT_IN_LIST)).toBe("default");
  expect(themeFromAddress("?theme=custom", WITH_CUSTOM)).toEqual({
    id: "custom",
    label: "Square amber",
  });
});

test("each theme has a description for the switcher, the person's own included", () => {
  expect(themeDescription("terminal")).toMatch(/monospace/);
  expect(themeDescription("custom")).toMatch(/ofs ui --theme/);
});

test("the switcher offers the person's theme under its label and sets data-theme=custom", () => {
  const fakes = fakeServices(
    new Map([
      [
        "/api/inbox/count",
        json({ now: "2026-03-08T12:00:00Z", open: 0, failed: 0, needsYou: 0 }),
      ],
    ]),
  );
  const store = memoryThemeStore();
  render(
    <App
      services={fakes.services}
      initialTheme="custom"
      themeStore={store}
      themes={WITH_CUSTOM}
    />,
  );
  expect(document.documentElement.getAttribute("data-theme")).toBe("custom");
  const select = screen.getByRole("combobox", { name: "Theme" });
  expect(
    within(select)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Default", "Terminal", "Soft", "Square amber"]);
  fireEvent.change(select, { target: { value: "soft" } });
  expect(document.documentElement.getAttribute("data-theme")).toBe("soft");
  fireEvent.change(select, { target: { value: "custom" } });
  expect(document.documentElement.getAttribute("data-theme")).toBe("custom");
  expect(store.written).toEqual(["soft", "custom"]);
});
