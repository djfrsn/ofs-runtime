/** Made-up answers for the states of the new-scorer form: a kept draft, and what the server says of it. */
import type { Session } from "../../../../src/app/act.ts";
import { SESSION_PATH } from "../../../../src/app/act.ts";
import type {
  DraftChecked,
  DraftPublished,
} from "../../../../src/app/act-draft.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { type FormData, keyOf, stagesPath } from "./draft.ts";
import { NOBODY, PERSON } from "./label-seed.ts";
import { SHOP } from "./seed.ts";

const DELEGATE: Session = {
  acts: { kind: "delegate", name: "foreman" },
  start: { may: true },
  token: "made-up",
};

/** A draft that is filled in. */
export const FILLED: FormData = {
  slug: "changelog-entry",
  description: "Every change a reader sees adds an entry to the changelog.",
  rubric:
    'Pass when the diff adds an entry under "Unreleased" that names the change in plain words.\n\nFail when a change a reader sees has no entry, or the entry only repeats the commit message.',
  labels: [
    { id: "a", value: "pass", score: "1" },
    { id: "b", value: "fail", score: "0" },
  ],
  passingScore: "0.8",
  samplingRate: "25",
  stages: ["implement"],
  model: "",
};

const FILLED_LONG: FormData = {
  ...FILLED,
  description: LONG,
  rubric: `${LONG}\n\n${LONG}`,
  model: UNBROKEN,
};

const PATH = "scorers/changelog-entry/scorer.md";

const CHECKED: DraftChecked = {
  path: PATH,
  exists: false,
  valid: true,
  diagnostics: [],
};

const CHECKED_INVALID: DraftChecked = {
  path: PATH,
  exists: false,
  valid: false,
  diagnostics: [
    {
      severity: "error",
      code: "scorers/unknown-stage",
      message:
        'the scorer names the stage "implement", which the blueprint does not have',
      file: PATH,
      pointer: "/stages/0",
      before: false,
    },
    {
      severity: "error",
      code: "blueprint/end-unreachable",
      message: "no way leads from the stage review to the end",
      file: "factory.yaml",
      before: true,
    },
  ],
};

const CHECKED_EXISTS: DraftChecked = {
  path: PATH,
  exists: true,
  valid: false,
  diagnostics: [],
};

const PUBLISHED: DraftPublished = {
  path: PATH,
  branch: "ofs/draft-scorer-changelog-entry",
  commit: "4f0c2d9a7b1e4f0c2d9a7b1e4f0c2d9a7b1e4f0c",
  base: "main",
  pushed: true,
  pullRequest: "https://github.com/example/shop/pull/41",
};

const PUBLISHED_LOCAL: DraftPublished = {
  path: PATH,
  branch: "ofs/draft-scorer-changelog-entry",
  commit: "4f0c2d9a7b1e4f0c2d9a7b1e4f0c2d9a7b1e4f0c",
  base: "main",
  pushed: false,
  note: "The factory's repository has no remote, so the branch was left in it and no pull request was opened. Merge the branch yourself.",
};

const DRAFT_REFUSED = {
  error:
    "the branch ofs/draft-scorer-changelog-entry already exists in the factory's repository: a draft of this name was published before. Delete the branch, or give the draft another name",
  command: "ofs validate '<the factory'\\''s folder>'",
};

const STAGES = {
  blueprint: {
    stages: [{ name: "triage" }, { name: "implement" }, { name: "review" }],
  },
};

/** A state of the form: the draft the browser kept, who the page acts as, and the server's answer. */
const draftState = (
  name: string,
  more: {
    readonly form?: FormData;
    readonly act?: MadeUpAct;
    readonly who?: "nobody" | "delegate";
    readonly stages?: boolean;
  } = {},
): PageState => ({
  name,
  at: "scorers/new",
  answers: new Map<string, object>([
    [
      SESSION_PATH,
      more.who === "nobody"
        ? NOBODY
        : more.who === "delegate"
          ? DELEGATE
          : PERSON,
    ],
    [stagesPath(SHOP.id), more.stages === false ? {} : STAGES],
  ]),
  ...(more.form !== undefined && {
    kept: new Map([[keyOf(SHOP.id), JSON.stringify(more.form)]]),
  }),
  ...(more.act !== undefined && { act: more.act }),
});

export const DRAFT_STATES: readonly (readonly [string, PageState])[] = [
  ["new", draftState("A new scorer, nothing typed")],
  [
    "new-filled",
    // One answer stands for both acts: each reads the fields of its own.
    draftState("A new scorer, filled in", {
      form: FILLED,
      act: { status: 200, says: { ...CHECKED, ...PUBLISHED } },
    }),
  ],
  [
    "new-invalid",
    draftState("A new scorer the factory does not validate with", {
      form: FILLED,
      act: { status: 200, says: CHECKED_INVALID },
    }),
  ],
  [
    "new-exists",
    draftState("A new scorer whose file is there", {
      form: FILLED,
      act: { status: 200, says: CHECKED_EXISTS },
    }),
  ],
  [
    "new-local",
    draftState("A new scorer in a repository without a remote", {
      form: FILLED,
      act: { status: 200, says: { ...CHECKED, ...PUBLISHED_LOCAL } },
    }),
  ],
  [
    "new-refused",
    draftState("A new scorer the server refuses", {
      form: FILLED,
      act: { status: 409, says: DRAFT_REFUSED },
    }),
  ],
  [
    "new-sending",
    draftState("A new scorer, not answered yet", {
      form: FILLED,
      act: { status: "never" },
    }),
  ],
  [
    "new-read-only",
    draftState("A new scorer on a control room that only reads", {
      form: FILLED,
      who: "nobody",
    }),
  ],
  [
    "new-delegate",
    draftState("A new scorer on a control room that acts as a delegate", {
      form: FILLED,
      who: "delegate",
      act: { status: 200, says: CHECKED },
    }),
  ],
  [
    "new-no-stages",
    draftState("A new scorer of a factory whose files do not load", {
      form: FILLED,
      stages: false,
    }),
  ],
  ["new-long", draftState("A new scorer, long text", { form: FILLED_LONG })],
];
