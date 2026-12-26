/**
 * The browser suite holds a list of what the workbench must draw, written out by hand
 * (`test/browser/next/sections-<name>.ts`), and it runs only after a merge. Here the names of the
 * sections and of their states are compared with the workbench's own, as data and without a
 * browser, so a state that is missing in one of the two fails before the merge. So does a section
 * that is listed twice, and a state drawn on one surface only that the list does not name as `once`.
 * What a state looks like, and which surfaces a section has, are the browser suite's.
 */
import { expect, test } from "vitest";
import type { DrawnSection } from "../../../test/browser/next/sections.ts";
import { type BenchSection, PAPER } from "./bench.tsx";
import { SECTIONS } from "./sections.ts";

/**
 * The files of that folder that may hold sections; `NAMED` leaves those its `sections.ts` finds. It
 * cannot be imported here: it imports the files by the address of its own, which Vite rewrites in a
 * test that has a DOM.
 */
const FILES = import.meta.glob<readonly DrawnSection[]>(
  [
    "../../../test/browser/next/sections-*.ts",
    "!../../../test/browser/next/*.test.ts",
  ],
  { eager: true, import: "SECTIONS" },
);

/** The pattern of `sections.ts` there: a name with one more dot is no file of the suite's. */
const NAMED = /\/sections-[\w-]+\.ts$/;

interface Drawn extends Pick<BenchSection, "id" | "on"> {
  readonly states: readonly Pick<
    BenchSection["states"][number],
    "name" | "only"
  >[];
}

interface Listed {
  readonly id: string;
  readonly states: readonly string[];
  /** The state that is drawn on the first surface only. */
  readonly once: string | undefined;
  /** From the repository's root. */
  readonly file: string;
}

const LISTED: readonly Listed[] = Object.entries(FILES)
  .filter(([path]) => NAMED.test(path))
  .flatMap(([path, sections]) =>
    sections.map(({ id, states, once }) => ({
      id,
      states,
      once,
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

/**
 * Whether the list says which state is drawn on one surface only. On a section with one surface
 * there is nothing to say.
 */
function onceIn({ id, states, on = PAPER }: Drawn, listed: Listed): string[] {
  const single = states.flatMap(({ name, only }) =>
    on.length > 1 && only !== undefined ? [name] : [],
  );
  const { file, once } = listed;
  if (single.join("\n") === (once ?? "")) return [];
  const has = single.map((name) => `“${name}”`).join(", ") || "no state";
  const says = once === undefined ? "has no `once`" : `has \`once\` “${once}”`;
  return [
    `section “${id}”: the workbench draws ${has} on one surface only, and its list in ${file} ${says}`,
  ];
}

/** The sections that more than one entry of the lists has, which the browser suite refuses. */
const listedTwice = (listed: readonly Listed[]): string[] =>
  listed.flatMap(({ id, file }, at) => {
    const first = listed.findIndex((other) => other.id === id);
    return first === at
      ? []
      : [
          `section “${id}”: ${listed[first]?.file} and ${file} both list it; take it out of one`,
        ];
  });

/** Every difference between the workbench and the browser suite's lists, as a sentence each. */
function differences(
  drawn: readonly Drawn[],
  listed: readonly Listed[],
): string[] {
  const lists = new Map(listed.map((section) => [section.id, section]));
  const ids = new Set(drawn.map(({ id }) => id));
  return [
    ...listedTwice(listed),
    ...drawn.flatMap((section) => {
      const { id, states } = section;
      const names = states.map(({ name }) => name);
      const list = lists.get(id);
      return list === undefined
        ? [
            `section “${id}”: no list of the browser suite has it; add it to a file test/browser/next/sections-<name>.ts, with its states: ${names.join(" | ")}`,
          ]
        : [...differencesIn(id, names, list), ...onceIn(section, list)];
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
      ? { ...section, states: change(section.states) }
      : section,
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

test("a section that two files list is named with both, also when the last of them is right", () => {
  const [first] = LISTED;
  if (first === undefined) throw new Error("no section is listed");
  const again = {
    ...first,
    states: [],
    file: "test/browser/next/sections-a.ts",
  };
  expect(differences(SECTIONS, [again, ...LISTED])).toEqual([
    `section “${first.id}”: ${again.file} and ${first.file} both list it; take it out of one`,
  ]);
});

test("a state drawn on one surface only is named when the list does not have it as `once`", () => {
  const only = (id: string) =>
    differences(
      withStates(id, (all) =>
        all.map((state, at) =>
          at === 0 ? { ...state, only: "window" as const } : state,
        ),
      ),
      LISTED,
    );
  expect(only("agent-mark")).toEqual([
    "section “agent-mark”: the workbench draws “Before the names of agents” on one surface only, and its list in test/browser/next/sections-agent-mark.ts has no `once`",
  ]);
  // A section with one surface draws each of its states there.
  expect(only("tasks")).toEqual([]);
  const everywhere = withStates("label-walk", (all) =>
    all.map(({ name }) => ({ name })),
  );
  expect(differences(everywhere, LISTED)).toEqual([
    "section “label-walk”: the workbench draws no state on one surface only, and its list in test/browser/next/sections-scorers.ts has `once` “A sample and its question”",
  ]);
});
