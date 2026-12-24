/** A change to files: its lines put in and taken away, and the files that have none to show. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { type ChangeFile, ChangeFiles } from "./change.tsx";
import { UNBROKEN } from "./samples.ts";

const WORKER: ChangeFile = {
  name: "workers/implementer/worker.md",
  change: "changed",
  added: 4,
  removed: 1,
  hunks: [
    {
      header: "@@ -12,3 +12,6 @@ ## Before you finish",
      lines: [
        { kind: "same", before: 12, after: 12, text: "## Before you finish" },
        {
          kind: "removed",
          before: 13,
          text: "- Tell the reviewer you are done.",
        },
        {
          kind: "added",
          after: 13,
          text: "- Run the tests of the files you touched.",
        },
        {
          kind: "added",
          after: 14,
          text: "- Name the command and its last line in",
        },
        { kind: "added", after: 15, text: "  your answer." },
        { kind: "added", after: 16, text: "" },
        {
          kind: "same",
          before: 14,
          after: 17,
          text: "- Leave other files as they are.",
        },
      ],
    },
  ],
};

const OTHERS: readonly ChangeFile[] = [
  {
    name: "skills/edge-cases/SKILL.md",
    change: "added",
    added: 2,
    removed: 0,
    hunks: [
      {
        header: "@@ -0,0 +1,2 @@",
        lines: [
          { kind: "added", after: 1, text: "# Edge cases" },
          { kind: "added", after: 2, text: "<b>markup is text</b>" },
        ],
      },
    ],
  },
  {
    name: "workers/reviewer/notes.md",
    from: "workers/reviewer/old-notes.md",
    change: "renamed",
    added: 0,
    removed: 0,
    hunks: [],
  },
  {
    name: "workers/reviewer/mark.png",
    change: "changed",
    added: 0,
    removed: 0,
    binary: true,
    hunks: [],
  },
];

/** A hunk from its text: each line after its mark, as a diff is printed. */
function hunkOf(at: number, text: string): ChangeFile["hunks"][number] {
  const rows = text.split("\n");
  const count = (mark: string) =>
    rows.filter((row) => row.startsWith(mark) || row.startsWith(" ")).length;
  let [before, after] = [at, at];
  return {
    header: `@@ -${at},${count("-")} +${at},${count("+")} @@`,
    lines: rows.map((row) => {
      const line = row.slice(1);
      if (row.startsWith("-"))
        return { kind: "removed", before: before++, text: line };
      if (row.startsWith("+"))
        return { kind: "added", after: after++, text: line };
      return { kind: "same", before: before++, after: after++, text: line };
    }),
  };
}

const CODE: readonly ChangeFile[] = [
  {
    name: "scripts/report.ts",
    change: "changed",
    added: 8,
    removed: 5,
    hunks: [
      hunkOf(
        1,
        ` import { readFile } from "node:fs/promises";
 
-/** Prints one line. */
-export async function report(path: string) {
-  const text = await readFile(path);
+/**
+ * Prints how many lines a file has,
+ * or "none" for an empty one.
+ */
+export async function report(path: string): Promise<void> {
+  const text = await readFile(path, "utf8");
   const lines = text.split("\\n").length;`,
      ),
      hunkOf(
        24,
        `-  console.log(lines + " lines"); // to the terminal
-  return null;
+  console.log(\`\${path}:
+    \${lines > 0 ? lines : "none"} of 200\`);
 }`,
      ),
    ],
  },
  {
    name: "app/src/greeting.tsx",
    change: "changed",
    added: 7,
    removed: 1,
    hunks: [
      hunkOf(
        3,
        ` export function Greeting({ name }: { readonly name: string }) {
-  return <p>Hello {name}</p>;
+  const [open, setOpen] = useState(false);
+  return (
+    <Button look="ghost" onClick={() => setOpen(!open)}>
+      {/* What a reader sees first. */}
+      Hello {open ? name : "there"}
+    </Button>
+  );
 }`,
      ),
    ],
  },
  {
    name: "workers/reviewer/worker.md",
    change: "changed",
    added: 5,
    removed: 2,
    hunks: [
      hunkOf(
        1,
        ` ---
 name: reviewer
-description: Reads a change.
+description: "Reads a change, and says what is wrong."
 ---
 # Reviewer
 
-Run the tests.
+Run \`npm test\` and **say what it printed**.
+
+- A finding names its file.
+- See [the principles](docs/principles.md).`,
      ),
    ],
  },
  {
    name: "factory.yaml",
    change: "changed",
    added: 3,
    removed: 2,
    hunks: [
      hunkOf(
        7,
        ` stages:
   - name: review
-    maxAttempts: 1
-    worker: 'reviewer'
+    maxAttempts: 2 # one more look
+    worker: "reviewer"
+    optional: false`,
      ),
    ],
  },
];

const LONG: ChangeFile = {
  name: `workers/${UNBROKEN}/worker.md`,
  change: "changed",
  added: 1234,
  removed: 987,
  hunks: [
    {
      header: `@@ -10049,2 +10049,2 @@ ${UNBROKEN}`,
      lines: [
        { kind: "removed", before: 10_049, text: UNBROKEN },
        { kind: "added", after: 10_049, text: `${UNBROKEN} ${UNBROKEN}` },
      ],
    },
  ],
};

const STATES: readonly BenchState[] = [
  {
    name: "one file",
    draw: (surface) => (
      <ChangeFiles label={`One file, on the ${surface}`} files={[WORKER]} />
    ),
  },
  {
    name: "a new file, a renamed one and one that is not text",
    draw: (surface) => (
      <ChangeFiles label={`Other files, on the ${surface}`} files={OTHERS} />
    ),
  },
  {
    name: "a script, a component, a worker and a factory's file, their words in colours",
    draw: (surface) => (
      <ChangeFiles label={`Code, on the ${surface}`} files={CODE} />
    ),
  },
  {
    name: "long names and lines",
    draw: (surface) => (
      <ChangeFiles label={`Long lines, on the ${surface}`} files={[LONG]} />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "change", title: "Change", states: STATES, on: ["card"] },
];
