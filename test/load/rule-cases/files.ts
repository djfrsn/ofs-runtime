/** Rule cases: Valid factories, and the layout and files of a factory. */
import { chmodSync } from "node:fs";
import {
  F,
  FOREMAN,
  IMPL,
  REVIEWER,
  QUALITY,
  ROOT,
  DELIVER,
  CODE,
  CHECK,
  isRoot,
  type Case,
} from "./support.js";

export const FILE_CASES: Case[] = [
  // ----- valid factories -----------------------------------------------------
  { name: "minimal factory is valid", base: "minimal", expect: [] },
  { name: "fully featured factory is valid", base: "full", expect: [] },
  { name: "sample factory is valid", base: "sample", expect: [] },
  {
    name: "proof settings are valid",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "x-ofs"], {
        proofPlan: { gate: "signoff", approve: ["yes"] },
      });
      f.set(F, [...CODE, "x-ofs", "evidence"], "collect");
      f.set(F, ["x-ofs", "proof"], {
        allowUnproven: true,
        mutation: true,
        setup: "npm ci",
      });
    },
    expect: [],
  },
  {
    name: "valid: empty frontmatter, CRLF line endings, BOM, unknown top-level files",
    base: "minimal",
    mutate: (f) =>
      f
        .write("workers/helper/worker.md", "---\n---\nHelp.\n")
        .write(F, "\uFEFF" + f.read(F).replace(/\n/g, "\r\n"))
        .write(FOREMAN, f.read(FOREMAN).replace(/\n/g, "\r"))
        .write("README.md", "# notes\n")
        .write("docs/anything.txt", "not part of the factory"),
    expect: [],
  },
  {
    name: "valid: spawnableBy lists an existing worker, or is empty, without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f
        .write("workers/a/worker.md", "---\nspawnableBy: [foreman]\n---\nA.\n")
        .write("workers/b/worker.md", "---\nspawnableBy: []\n---\nB.\n"),
    expect: [],
  },
  {
    name: "valid: symlinks outside factory resource paths are ignored",
    base: "full",
    mutate: (f) => f.symlink("stages", "docs-link", "dir"),
    expect: [],
  },
  {
    name: "valid: Windows absolute hook path, disambiguated repositories, label exactly at passingScore",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["workerDefaults", "hooks", 0, "path"], "C:\\hooks\\default")
        .set(IMPL, ["requiredRepos", 1], {
          owner: "fixture-org",
          name: "web",
          codeForge: "gitlab",
        })
        .set(QUALITY, ["passingScore"], 1),
    expect: [],
  },
  {
    name: "valid: one repository forge inherited from a single codeForges entry",
    base: "minimal",
    mutate: (f) =>
      f
        .set(F, ["codeForges"], ["github"])
        .set(F, ["repositories"], [{ owner: "o", name: "r" }])
        .set(
          FOREMAN,
          ["requiredRepos"],
          [{ owner: "o", name: "r", codeForge: "github" }],
        ),
    expect: [],
  },
  {
    name: "valid: a scope stage may carry gates",
    base: "full",
    mutate: (f) =>
      f.set(F, [...DELIVER, "gates"], {
        ship: { prompt: "Ship it?", outputs: "yes or no" },
      }),
    expect: [],
  },

  // ----- layout and files ----------------------------------------------------
  {
    name: "missing factory.yaml",
    base: "minimal",
    mutate: (f) => f.remove(F),
    expect: [["layout/missing-factory", ROOT]],
  },
  {
    name: "factory.yaml is a directory",
    base: "minimal",
    mutate: (f) => f.remove(F).mkdir(F),
    expect: [["file/not-a-file", F]],
  },
  {
    name: "factory.yaml is a symlink",
    base: "minimal",
    mutate: (f) =>
      f.write("real.yaml", f.read(F)).remove(F).symlink("real.yaml", F),
    expect: [["file/symlink", F]],
  },
  {
    name: "worker directory without worker.md",
    base: "full",
    mutate: (f) => f.mkdir("workers/empty"),
    expect: [["layout/missing-resource-file", "workers/empty"]],
    warningsOnly: true,
  },
  {
    name: "runner with .yml extension",
    base: "full",
    mutate: (f) => f.write("runners/extra.yml", "platform:\n  os: windows\n"),
    expect: [["layout/unexpected-entry", "runners/extra.yml"]],
    warningsOnly: true,
  },
  {
    name: "worker.md is a symlink",
    base: "full",
    mutate: (f) =>
      f
        .write("elsewhere.md", f.read(REVIEWER))
        .remove(REVIEWER)
        .symlink("../../elsewhere.md", REVIEWER),
    expect: [["file/symlink", REVIEWER]],
  },
  {
    name: "worker directory is a symlink",
    base: "full",
    mutate: (f) => f.symlink("foreman", "workers/ghost", "dir"),
    expect: [["file/symlink", "workers/ghost"]],
  },
  {
    name: "prompt file is a symlink",
    base: "full",
    mutate: (f) =>
      f
        .write("other.md", "x")
        .remove("stages/triage.md")
        .symlink("../other.md", "stages/triage.md"),
    expect: [["file/symlink", F]],
  },
  {
    name: "prompt file below a symlinked directory",
    base: "full",
    mutate: (f) =>
      f
        .write("real-stages/triage.md", "x")
        .remove("stages")
        .symlink("real-stages", "stages", "dir"),
    expect: [["file/symlink", F]],
  },
  {
    name: "symlink inside a skills tree (warning)",
    base: "full",
    mutate: (f) => f.symlink("release-notes", "skills/alias", "dir"),
    expect: [["file/symlink", "skills/alias"]],
    warningsOnly: true,
  },
  {
    name: "unreadable file",
    base: "full",
    skip: isRoot || process.platform === "win32",
    mutate: (f) => chmodSync(f.path("webhooks/simple.yaml"), 0o000),
    expect: [["file/read-error", "webhooks/simple.yaml"]],
  },
  {
    name: "file is not UTF-8",
    base: "full",
    mutate: (f) =>
      f.write(
        "webhooks/simple.yaml",
        new Uint8Array([0x73, 0x3a, 0x20, 0xff, 0xfe, 0x0a]),
      ),
    expect: [["file/encoding", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML syntax error",
    base: "minimal",
    mutate: (f) => f.write(F, "name: [unclosed\n"),
    expect: [["yaml/syntax", F]],
  },
  {
    name: "YAML warning (unknown tag)",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: !custom SIMPLE_TOKEN\n"),
    expect: [["yaml/warning", "webhooks/simple.yaml"]],
    warningsOnly: true,
  },
  {
    name: "duplicate mapping key",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: A\nsecretName: B\n"),
    expect: [["yaml/duplicate-key", "webhooks/simple.yaml"]],
  },
  {
    name: "duplicate key in frontmatter",
    base: "full",
    mutate: (f) =>
      f.write(
        REVIEWER,
        "---\nworkerRole: review\nworkerRole: review\n---\nBody\n",
      ),
    expect: [["yaml/duplicate-key", REVIEWER]],
  },
  {
    name: "several YAML documents",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: A\n---\nsecretName: B\n"),
    expect: [["yaml/multiple-documents", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML file is a sequence",
    base: "full",
    mutate: (f) => f.write("webhooks/simple.yaml", "- secretName: A\n"),
    expect: [["yaml/not-mapping", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML file is empty",
    base: "full",
    mutate: (f) => f.write("webhooks/simple.yaml", "# nothing\n"),
    expect: [["yaml/not-mapping", "webhooks/simple.yaml"]],
  },
  {
    name: "frontmatter is a scalar",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "---\njust text\n---\nBody\n"),
    expect: [["yaml/not-mapping", REVIEWER]],
  },
  {
    name: "value without JSON equivalent",
    base: "full",
    mutate: (f) => f.set("runners/linux-small.yaml", ["x-limit"], Infinity),
    expect: [["yaml/unsupported-value", "runners/linux-small.yaml"]],
  },
  {
    name: "Markdown file without opening fence",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "workerRole: review\n---\nBody\n"),
    expect: [["frontmatter/missing-open", REVIEWER]],
  },
  {
    name: "Markdown file without closing fence",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "---\nworkerRole: review\nBody\n"),
    expect: [["frontmatter/missing-close", REVIEWER]],
  },
];
