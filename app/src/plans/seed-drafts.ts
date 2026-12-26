/** The made-up drafts of the workbench and the tests, in the frame's first factory. */
import { madeUpId, minutesAgo } from "../data/made-up.ts";
import { MAY_START } from "../pages/new-task/seed.ts";
import { type MadeUpAct, type PageState, PlainText } from "../pages/bench.ts";
import { PLANNED, QUEUED } from "./seed.ts";
import {
  type CommitWhere,
  type DraftData,
  type QueueData,
  type QueuedTask,
  previewPath,
  queuedDocumentPath,
  queuePath,
  stepsPath,
} from "./queue-reads.ts";

const NAME = "storefront";
const FACTORY = madeUpId(NAME, 0);

type Written = Partial<QueuedTask> & Pick<QueuedTask, "key" | "title">;

const REQUEST = `A note can be shared by a link. Who has the link reads the note and changes nothing.

## Why

Today a note is copied into a mail to show it, and the copy is old the next day.

## What to build

- **Share** in the menu of a note makes the link and copies it.
- The page of a link shows the note as it is now, without the sidebar.
- A note that is deleted says so at its link.

Files: \`src/share/link.ts\`, \`src/notes/menu.tsx\``;

const CRITERIA = [
  "Given a note, when it is shared, then a link to it is on the clipboard.",
  "Given a link, when it is opened, then the note shows as it is now and has no field.",
  "Given a note that was deleted, when its link is opened, then the page says so.",
];

const documentOf = (name: string, kind: "html" | "markdown" | "text") => ({
  name,
  title: name.replace(/\.\w+$/, ""),
  kind,
  size: 2_400,
  sha256: `${kind}-of-${name}`.padEnd(64, "0"),
});

export const taskOf = (task: Written): QueuedTask => ({
  request: REQUEST,
  criteria: CRITERIA,
  documents: [],
  after: [],
  files: [],
  branch: null,
  on: null,
  feature: null,
  note: null,
  state: "draft",
  taskId: null,
  paused: false,
  waitsFor: [],
  needsDetails: false,
  editedAt: minutesAgo(64),
  ...task,
});

/** Each waits for what is before it, where it names that. */
export const joined = (tasks: readonly QueuedTask[]): QueuedTask[] => {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  return tasks.map((task) => ({
    ...task,
    waitsFor: task.after.map((key) => {
      const title = byKey.get(key)?.title;
      return {
        key,
        landed: byKey.get(key)?.state === "landed",
        ...(title !== undefined && { title }),
      };
    }),
  }));
};

export const BARE = { request: "", criteria: [], needsDetails: true };
const SHEET = documentOf("share-dialog.html", "html");
const NOTES = documentOf("words.md", "markdown");

const SHARING = [
  taskOf({
    key: "X-link",
    title: "Share a note by a link",
    feature: "Links",
    documents: [SHEET, NOTES],
  }),
  taskOf({
    key: "X-stop",
    title: "Stop sharing a note",
    feature: "Links",
    after: ["X-link"],
    documents: [SHEET],
    news: "changed",
    editedAt: minutesAgo(4),
    was: {
      request: REQUEST.replace(
        "- A note that is deleted says so at its link.",
        "- A link ends by itself after 30 days.",
      ),
      criteria: [
        ...CRITERIA.slice(0, 2),
        "Given a link that is 30 days old, when it is opened, then it leads nowhere.",
      ],
    },
  }),
  taskOf({
    key: "X-visits",
    title: "Count who opened a link",
    feature: "Links",
    after: ["X-link", "X-headings"],
    news: "new",
    editedAt: minutesAgo(3),
  }),
  taskOf({
    key: "X-password",
    title: "Ask for a password",
    feature: "Links",
    after: ["X-link"],
    news: "removed",
    removed: true,
  }),
  taskOf({
    key: "X-invite",
    title: "Invite somebody to a note",
    feature: "People",
    after: ["X-stop"],
    documents: [NOTES],
  }),
  taskOf({
    key: "X-people",
    title: "List who can read a note",
    feature: "People",
    after: ["X-invite"],
    ...BARE,
    editing: true,
    editedAt: minutesAgo(0),
  }),
  taskOf({
    key: "X-leave",
    title: "Leave a shared note",
    feature: "People",
    ...BARE,
  }),
];

const OFFLINE = [
  taskOf({
    key: "X-keep-notes",
    title: "Keep the open notes on the device",
    feature: "Offline",
  }),
  taskOf({
    key: "X-merge",
    title: "Bring two versions together",
    feature: "Offline",
    after: ["X-keep-notes"],
  }),
];

const queuedOf = (key: string, title: string, more: Partial<Written> = {}) =>
  taskOf({ key, title, state: "queued", ...more });

/** Keys the made-up plans have too, so the tab Plans opens the window of each. */
const WAITING = [
  queuedOf("X-keep", "Keep results while typing", { feature: "Palette" }),
  queuedOf("X-folder", "Filter by folder", {
    feature: "Palette",
    after: ["X-inside"],
  }),
  queuedOf("X-colour", "Colour a tag", { feature: "Tag pages", ...BARE }),
];
const HEADINGS = queuedOf("X-headings", "Show headings", {
  state: "started",
  taskId: "t-headings",
});

const draftOf = (
  id: string,
  name: string,
  about: string | null,
  tasks: readonly QueuedTask[],
  more: Partial<DraftData> = {},
): DraftData => {
  const having = (news: QueuedTask["news"]) =>
    tasks.filter((task) => task.news === news).length;
  return {
    id,
    name,
    about,
    tasks: tasks.map(({ key }) => key),
    news: {
      new: having("new"),
      changed: having("changed"),
      removed: having("removed"),
    },
    editing: false,
    editedAt: minutesAgo(26 * 60),
    ...more,
  };
};

const SHARE = draftOf(
  "d-share",
  "Share notes",
  "A note can be read by others without an account, and its owner sees who does.",
  SHARING,
  { editing: true, editedAt: minutesAgo(0) },
);
const AWAY = draftOf("d-away", "Notes without a connection", null, OFFLINE);

const LANES: QueueData["lanes"] = [
  {
    name: "Main",
    paused: false,
    tasks: ["X-headings", "X-keep", "X-folder", "X-colour"],
  },
  { name: "Small fixes", paused: true, tasks: [] },
];

const queueOf = (
  drafts: readonly DraftData[],
  tasks: readonly QueuedTask[],
  more: Partial<QueueData> = {},
): QueueData => ({
  now: minutesAgo(0),
  factory: { id: FACTORY, name: NAME },
  version: 41,
  lanes: LANES,
  backlog: [],
  drafts: [...drafts],
  tasks: joined([HEADINGS, ...WAITING, ...tasks]),
  ...more,
});

const WITH_TWO = queueOf([SHARE, AWAY], [...SHARING, ...OFFLINE]);

const STEPS = {
  steps: [
    { to: "top", moved: ["X-stop"] },
    { to: "down", moved: [] },
    { to: "end", moved: [] },
  ],
};

const kept = (tasks: readonly QueuedTask[]) =>
  tasks.flatMap(({ key, removed }) => (removed ? [] : [key]));

/** What the server answers to where the tasks of a draft would sit. */
const previews = (
  draft: string,
  keys: readonly string[],
  lanes: QueueData["lanes"],
  waiting: readonly string[],
): [string, object][] =>
  (lanes.length === 0 ? [{ name: undefined, tasks: waiting }] : lanes).flatMap(
    ({ name: lane, tasks }) => {
      const there = tasks.filter((key) => key !== "X-headings");
      const where = (front: boolean): CommitWhere => ({ draft, lane, front });
      return [
        [
          previewPath(FACTORY, where(false)),
          { version: 41, moved: [], notes: [], order: [...there, ...keys] },
        ],
        [
          previewPath(FACTORY, where(true)),
          { version: 41, moved: [], notes: [], order: [...keys, ...there] },
        ],
      ];
    },
  );

const WORDS = `# Words

What the page says of a shared note.

- In the menu: **Share**
- Once it is shared: **Link copied**`;

/** The queue, and what is asked about it beside. */
const draftsAnswer = (
  queue: QueueData,
  more: readonly [string, object][] = [],
): ReadonlyMap<string, object> =>
  new Map([
    ...PLANNED,
    [queuePath(FACTORY), queue],
    [
      queuedDocumentPath(FACTORY, "X-link", NOTES),
      new PlainText(WORDS),
    ] satisfies [string, object],
    ...["X-link", "X-stop", "X-visits", "X-invite"].map(
      (key): [string, object] => [stepsPath(FACTORY, [key]), STEPS],
    ),
    ...more,
  ]);

const TWO = draftsAnswer(
  WITH_TWO,
  previews("d-share", kept(SHARING), LANES, []),
);

/** What the made-up server says to any act it takes. */
export const TAKES: MadeUpAct = {
  status: 200,
  says: { version: 42, change: 42, summary: "done", moved: [], notes: [] },
};

const SENTENCE =
  "The page of a link keeps the place a reader was at when the note changes under them, on a narrow screen too. ";
/** As long as the longest there are. */
export const LONG_REQUEST = [
  REQUEST,
  ...Array.from(
    { length: 14 },
    (_, at) =>
      `## Part ${at + 1}\n\n${SENTENCE.repeat(3)}\n\n1. ${SENTENCE}\n2. \`src/share/part-${at + 1}.ts\`: ${SENTENCE}`,
  ),
].join("\n\n");
const ELEVEN = Array.from(
  { length: 11 },
  (_, at) => `Given part ${at + 1}, when it is read, then ${SENTENCE.trim()}`,
);
const LONG = "a-name-that-does-not-fit-on-one-line-of-any-window-there-is";
const LONG_WORDS =
  "Notes in every folder of every shared notebook open, close, print and are found again without a reader waiting for them";
const LONG_TASKS = [
  taskOf({
    key: "X-long",
    title: LONG_WORDS,
    feature: LONG_WORDS,
    request: LONG_REQUEST,
    criteria: ELEVEN,
    documents: [documentOf(`${LONG}.md`, "markdown")],
    branch: LONG,
    news: "new",
  }),
  taskOf({
    key: `X-${LONG}`,
    title: LONG,
    feature: LONG_WORDS,
    after: ["X-long", "X-colour"],
    documents: [NOTES],
    news: "changed",
    was: { title: LONG_WORDS, branch: "main" },
  }),
  taskOf({ key: "X-other", title: LONG_WORDS, feature: LONG }),
];

const at = (draft?: string) =>
  `tasks?tab=drafts${draft === undefined ? "" : `&draft=${draft}`}`;

/** States of the Tasks page. */
export const DRAFT_STATES: readonly [string, PageState][] = [
  ["drafts", { name: "The drafts", at: at(), answers: TWO }],
  [
    "drafts-none",
    { name: "No draft", at: at(), answers: draftsAnswer(queueOf([], [])) },
  ],
  [
    "drafts-loading",
    {
      name: "The drafts are not here yet",
      at: at(),
      awaited: [queuePath(FACTORY)],
    },
  ],
  [
    "draft",
    {
      name: "A draft an agent is changing",
      at: at("d-share"),
      answers: new Map([...TWO, ...MAY_START]),
      act: TAKES,
    },
  ],
  [
    "draft-seen",
    {
      name: "A draft without changes",
      at: at("d-away"),
      answers: new Map([
        ...draftsAnswer(WITH_TWO, previews("d-away", kept(OFFLINE), LANES, [])),
        ...MAY_START,
      ]),
      act: TAKES,
    },
  ],
  [
    "draft-empty",
    {
      name: "A draft with no task yet",
      at: at("d-empty"),
      answers: new Map([
        ...draftsAnswer(
          queueOf([draftOf("d-empty", "Printing", null, [])], []),
        ),
        ...MAY_START,
      ]),
    },
  ],
  [
    "draft-pool",
    {
      name: "A draft of a queue without lanes",
      at: at("d-away"),
      answers: new Map([
        ...draftsAnswer(
          queueOf([AWAY], OFFLINE, {
            lanes: [],
            pool: { tasks: ["X-keep"] },
          }),
          previews("d-away", kept(OFFLINE), [], ["X-keep"]),
        ),
        ...MAY_START,
      ]),
      act: TAKES,
    },
  ],
  [
    "draft-read-only",
    {
      name: "A draft the reader may not change",
      at: at("d-share"),
      answers: TWO,
    },
  ],
  [
    "draft-long-names",
    {
      name: "A draft, long names",
      at: at("d-long"),
      answers: new Map([
        ...draftsAnswer(
          queueOf(
            [draftOf("d-long", LONG_WORDS, LONG_WORDS, LONG_TASKS)],
            LONG_TASKS,
            {
              lanes: [{ name: LONG_WORDS, paused: true, tasks: ["X-keep"] }],
            },
          ),
          previews(
            "d-long",
            kept(LONG_TASKS),
            [{ name: LONG_WORDS, paused: true, tasks: ["X-keep"] }],
            [],
          ),
        ),
        ...MAY_START,
      ]),
      act: TAKES,
    },
  ],
  [
    "plans-new",
    {
      name: "The queue, opened on new tasks",
      at: "tasks?tab=plans&new=X-keep&new=X-folder",
      answers: new Map([...TWO, ...QUEUED]),
    },
  ],
];
