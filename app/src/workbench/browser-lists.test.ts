/**
 * The browser suite holds a list of what the workbench must draw, written out by hand
 * (`test/browser/next/sections-<name>.ts`), and it runs only after a merge. Here the names of the
 * sections and of their states are compared with the workbench's own, as data and without a
 * browser, so a state that is missing in one of the two fails before the merge. What a state looks
 * like, and the surfaces it is drawn on, are the browser suite's.
 */
import { expect, test } from "vitest";
import type { DrawnSection } from "../../../test/browser/next/sections.ts";
import { SECTIONS } from "./sections.ts";

/**
 * The same files as `sections.ts` of that folder finds. It cannot be imported here: it imports the
 * files by the address of its own, which Vite rewrites in a test that has a DOM.
 */
const FILES = import.meta.glob<readonly DrawnSection[]>(
  [
    "../../../test/browser/next/sections-*.ts",
    "!../../../test/browser/next/*.test.ts",
  ],
  { eager: true, import: "SECTIONS" },
);

interface Drawn {
  readonly id: string;
  readonly states: readonly { readonly name: string }[];
}

interface Listed {
  readonly id: string;
  readonly states: readonly string[];
  /** From the repository's root. */
  readonly file: string;
}

const LISTED: readonly Listed[] = Object.entries(FILES).flatMap(
  ([path, sections]) =>
    sections.map(({ id, states }) => ({
      id,
      states,
      file: path.replace("../../../", ""),
    })),
);

/** What differs between the states of one section, each with the file to change. */
function differencesIn(id: string, drawn: readonly string[], listed: Listed) {
  const { file } = listed;
  const missing = drawn.flatMap((name, at) => {
    if (listed.states.includes(name)) return [];
    const place = at === 0 ? "first" : `after “${drawn[at - 1]}”`;
    return [
      `section “${id}”: the workbench has the state “${name}” and the browser suite's list does not; add it to ${file}, ${place}`,
    ];
  });
  const gone = listed.states
    .filter((name) => !drawn.includes(name))
    .map(
      (name) =>
        `section “${id}”: ${file} lists the state “${name}” and the workbench does not have it; bring it back, or take it out of the list when it was meant to go`,
    );
  const found = [...missing, ...gone];
  if (found.length > 0 || drawn.join("\n") === listed.states.join("\n"))
    return found;
  return [
    `section “${id}”: ${file} lists its states in another order than the workbench, which has: ${drawn.join(" | ")}`,
  ];
}

/** Every difference between the workbench and the browser suite's lists, as a sentence each. */
function differences(
  drawn: readonly Drawn[],
  listed: readonly Listed[],
): string[] {
  const lists = new Map(listed.map((section) => [section.id, section]));
  const ids = new Set(drawn.map(({ id }) => id));
  return [
    ...drawn.flatMap(({ id, states }) => {
      const names = states.map(({ name }) => name);
      const list = lists.get(id);
      return list === undefined
        ? [
            `section “${id}”: no list of the browser suite has it; add it to a file test/browser/next/sections-<name>.ts, with its states: ${names.join(" | ")}`,
          ]
        : differencesIn(id, names, list);
    }),
    ...listed
      .filter(({ id }) => !ids.has(id))
      .map(
        ({ id, file }) =>
          `section “${id}”: ${file} lists it and the workbench does not have it; bring it back, or take it out of the list when it was meant to go`,
      ),
  ];
}

test("the browser suite's lists name every section of the workbench and each of its states, in order", () => {
  expect(LISTED.length).toBeGreaterThan(0);
  expect(differences(SECTIONS, LISTED)).toEqual([]);
});

/** The workbench with the states of one section changed. */
const withStates = (
  id: string,
  change: (states: Drawn["states"]) => Drawn["states"],
): Drawn[] =>
  SECTIONS.map((section) =>
    section.id === id
      ? { id, states: change(section.states) }
      : { id: section.id, states: section.states },
  );

test("a state added to any section is named, with its section and the file to add it to", () => {
  for (const { id, file, states } of LISTED)
    expect(
      differences(
        withStates(id, (all) => [...all, { name: "A new state" }]),
        LISTED,
      ),
    ).toEqual([
      `section “${id}”: the workbench has the state “A new state” and the browser suite's list does not; add it to ${file}, after “${states.at(-1)}”`,
    ]);
});

test("a state that is gone, a change of order, and a section on one side only are named too", () => {
  const without = differences(
    withStates("agent-mark", (all) => all.slice(1)),
    LISTED,
  );
  expect(without).toHaveLength(1);
  expect(without[0]).toContain(
    "section “agent-mark”: test/browser/next/sections-agent-mark.ts lists the state “Before the names of agents”",
  );
  const turned = differences(
    withStates("agent-mark", (all) => all.toReversed()),
    LISTED,
  );
  expect(turned).toHaveLength(1);
  expect(turned[0]).toContain("in another order");
  const [first, ...rest] = LISTED;
  expect(differences(SECTIONS, rest)).toEqual([
    expect.stringContaining(`section “${first?.id}”: no list of the browser`),
  ]);
  expect(
    differences(
      SECTIONS.filter(({ id }) => id !== first?.id),
      LISTED,
    ),
  ).toEqual([
    expect.stringContaining(`section “${first?.id}”: ${first?.file} lists it`),
  ]);
});
