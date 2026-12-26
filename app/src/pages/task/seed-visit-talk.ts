/**
 * A made-up conversation with every kind of what comes back from a call: once ended, and once while
 * its third turn runs. Its first turn is of before results were kept. Every name is made up.
 */
import { NOT_KEPT } from "../../../../src/model/conversation.ts";
import type {
  ContentView,
  ConversationEntryView,
  ConversationTurnView,
} from "../../../../src/ui/server/api/conversation-types.ts";
import type { TurnCallView } from "../../../../src/ui/server/api/visit-types.ts";
import { PlainText, type PageState } from "../bench.ts";
import { piecesOf, talkOf } from "./seed-activity.ts";
import {
  BOARD_DONE,
  BOARD_RUNNING,
  BOARD_THIRD_TURN,
} from "./seed-visit-board.ts";
import { talkState } from "./seed-visit.ts";
import { contentPath, TAIL } from "./talk-reads.ts";

type CallView = Extract<ConversationEntryView, { type: "call" }>;
type Kind = NonNullable<CallView["result"]>["kind"];

/** A call as it is made up: what it was, what it was asked with, and what came back. */
interface MadeUp {
  readonly kind: string;
  readonly title: string;
  readonly command?: string;
  readonly input?: object;
  readonly at?: { readonly path: string; readonly line?: number };
  readonly came: Kind;
  readonly text?: string;
  readonly mime?: string;
  readonly exit?: number;
  readonly seconds?: number;
  /** The place of the call that started the helper agent it is of. */
  readonly of?: number;
  /** What else its record says: that it failed, or was refused. */
  readonly says?: Partial<TurnCallView>;
}

/** The entries of one turn as they are added, and the answers for what they hold. */
class MadeTalk {
  readonly entries: ConversationEntryView[] = [];
  readonly answers: [string, object][] = [];
  private readonly task: string;
  private readonly event: string;
  private readonly seq: number;
  private clock: number;
  private contents = 0;
  private calls = 0;

  constructor(task: string, turn: ConversationTurnView) {
    this.task = task;
    this.event = turn.event ?? "";
    this.seq = turn.turn.seq;
    this.clock = Date.parse(turn.turn.startedAt);
  }

  private later(seconds: number): string {
    this.clock += seconds * 1000;
    return new Date(this.clock).toISOString();
  }

  private content(text: string): ContentView {
    this.contents += 1;
    const id = this.contents;
    const size = new TextEncoder().encode(text).length;
    const path = contentPath(this.task, this.event, id);
    this.answers.push(
      [`${path}?limit=1000000`, new PlainText(text)],
      // The end of a long one, as the row asks for it to say why it failed.
      [
        `${path}?offset=${Math.max(0, size - TAIL)}&limit=1000000`,
        new PlainText(text.slice(-TAIL)),
      ],
    );
    return { id, size };
  }

  thought(text: string, seconds: number): this {
    const at = this.later(1);
    this.entries.push({ type: "thinking", at, text: this.content(text) });
    this.clock += (seconds - 1) * 1000;
    return this;
  }

  todo(items: readonly { content: string; status: string }[]): this {
    this.entries.push({
      type: "todo",
      at: this.later(1),
      list: this.content(JSON.stringify(items)),
    });
    return this;
  }

  call(made: MadeUp): this {
    this.calls += 1;
    const at = this.later(1);
    const call: TurnCallView = {
      turn: this.seq,
      n: this.calls,
      kind: made.kind,
      title: made.title,
      decision: "allowed",
      status: "completed",
      at,
      endedAt: this.later(made.seconds ?? 1),
      ...made.says,
    };
    if (made.command !== undefined) call.command = made.command;
    const entry: CallView = { type: "call", n: this.calls, at, call };
    if (made.of !== undefined) entry.of = made.of;
    if (made.input !== undefined)
      entry.input = this.content(JSON.stringify(made.input));
    if (made.at !== undefined) entry.locations = [made.at];
    entry.result = {
      kind: made.came,
      parts: made.text === undefined ? [] : [this.content(made.text)],
    };
    if (made.exit !== undefined) entry.result.exitCode = made.exit;
    const [part] = entry.result.parts;
    if (made.mime !== undefined && part !== undefined) part.mime = made.mime;
    this.entries.push(entry);
    return this;
  }
}

const SOURCE = [
  'import { flags } from "../flags";',
  "",
  "// Off until the person turns it on.",
  "export function Notifications() {",
  "  if (!flags.pushOptIn) return null;",
  '  return <Toggle label="Push notifications" />;',
  "}",
];

const read = (path: string, lines: readonly string[] = SOURCE): MadeUp => ({
  kind: "read",
  title: `Read ${path}`,
  input: { file_path: path },
  at: { path, line: 1 },
  came: "file",
  text: `${lines.join("\n")}\n`,
});

const run = (
  command: string,
  text: string,
  exit: number,
  seconds: number,
): MadeUp => ({
  kind: "execute",
  title: command,
  command,
  input: { command },
  came: "output",
  ...(text !== "" && { text }),
  exit,
  seconds,
  says: { status: exit === 0 ? "completed" : "failed" },
});

const PASSED = Array.from(
  { length: 30 },
  (_, at) => `✓ src/part-${at + 1}/state.test.ts (${at + 3})`,
);
/** Its error lies in the middle: neither among the first lines nor the last. */
const FAILED_TESTS = [
  ...PASSED.slice(0, 18),
  "FAIL src/settings/Notifications.test.tsx > keeps the choice",
  '  expected "on", received "off"',
  "  at src/settings/Notifications.test.tsx:41:18",
  ...PASSED.slice(18),
  "",
  "Tests  1 failed | 213 passed (214)",
  "Time   37.8s",
].join("\n");

/** Were it drawn as markup, this would run. */
export const MARKUP =
  "<script>window.reached = true</script><img src=x onerror='window.reached = true'><b>bold</b>";

/** Over 500 KB, as a tool of a day's log may give. */
const LARGE = Array.from(
  { length: 9000 },
  (_, at) =>
    `2026-01-15T10:${String(at % 60).padStart(2, "0")} request ${at + 1} answered 200 in 12 ms`,
).join("\n");

function everyKind(talk: MadeTalk): void {
  talk
    .thought(
      "The toggle has to stay behind its flag. I should find everything that reads the flag before I change how it is made.",
      6,
    )
    .todo([
      { content: "Read the spec", status: "completed" },
      { content: "Add the toggle", status: "in_progress" },
      { content: "Test the choice", status: "pending" },
    ])
    .call(read("src/settings/Notifications.tsx"))
    .call(
      read("src/flags.ts", [
        "export const flags = {",
        "  pushOptIn: false,",
        "};",
      ]),
    )
    .call(
      read("docs/specs/push-opt-in.md", [
        "# Push opt-in",
        "",
        "Off by default.",
      ]),
    )
    .call({
      kind: "search",
      title: 'grep "pushOptIn" src',
      input: { pattern: "pushOptIn", path: "src" },
      came: "matches",
      text: [
        "src/flags.ts:2:  pushOptIn: false,",
        "src/settings/Notifications.tsx:5:  if (!flags.pushOptIn) return null;",
        "src/settings/index.ts:11:export const shown = flags.pushOptIn;",
      ].join("\n"),
    })
    .call({
      kind: "edit",
      title: "Edit src/settings/Notifications.tsx",
      input: { file_path: "src/settings/Notifications.tsx" },
      at: { path: "src/settings/Notifications.tsx", line: 4 },
      came: "change",
      text: JSON.stringify([
        {
          path: "src/settings/Notifications.tsx",
          oldText: SOURCE.slice(3).join("\n"),
          newText: [
            "export function Notifications() {",
            "  const [on, setOn] = useChoice();",
            "  if (!flags.pushOptIn) return null;",
            '  return <Toggle label="Push notifications" on={on} onTurn={setOn} />;',
            "}",
          ].join("\n"),
        },
      ]),
    })
    .thought("Now the picture of the page, to see that nothing moved.", 3)
    .call({
      kind: "other",
      title: "mcp__browser__take_screenshot",
      input: { url: "http://localhost:4000/settings" },
      came: "picture",
      text: "",
      mime: "image/png",
      seconds: 2,
    })
    .call(run("npx eslint .", "", 0, 4))
    .call({
      kind: "other",
      title: "mcp__tracker__list_issues",
      input: { state: "open", label: "settings" },
      came: "list",
      text: JSON.stringify([
        { number: 132, title: "Settings: push opt-in", author: "river" },
        {
          number: 129,
          title: "Settings: the order of the list",
          author: "sam",
        },
      ]),
    })
    .call({
      kind: "other",
      title: "mcp__tracker__get_issue",
      input: { id: "SHOP-218" },
      came: "record",
      text: JSON.stringify({
        title: "Ask before the first notification",
        state: "In progress",
        priority: 2,
        labels: ["settings", "push"],
      }),
    })
    .call({
      kind: "other",
      title: "Weather station",
      came: "text",
      text: `ok 21.4C rh=48 ${MARKUP}`,
    });
  const helper = talk.entries.filter(({ type }) => type === "call").length + 1;
  talk
    .call({
      kind: "think",
      title: "Who else reads the flag?",
      input: { prompt: "Find every place that reads the flag pushOptIn." },
      came: "text",
      text: "Two places do: the settings screen and its list.",
      seconds: 41,
    })
    .call({ ...read("src/settings/index.ts"), of: helper })
    .call({
      ...run("git log --oneline -3", "4e1f0aa Settings: order\n", 0, 1),
      of: helper,
    });
}

function goingWrong(talk: MadeTalk): void {
  talk
    .call(
      run(
        "npm test -- src/settings",
        "Exit code 2\nerror: no such folder: src/setings\n",
        2,
        1,
      ),
    )
    .call({
      kind: "execute",
      title: "npm install @example/push-notifications",
      command: "npm install @example/push-notifications",
      came: "nothing",
      says: {
        decision: "denied",
        status: "failed",
        reason: "no new packages without a person",
        from: "factory",
      },
    })
    .call(run("cat day.log", LARGE, 0, 1))
    .call(run("npm test", FAILED_TESTS, 1, 38))
    .thought(
      "It expected “on” and got “off”: the choice is not kept. **The key is made anew** each time.",
      9,
    )
    .call(run("npm test -- src/flags", PASSED.join("\n"), 0, 37));
}

const RUNNING_CALLS: readonly Partial<TurnCallView>[] = [
  { kind: "read", title: "Read src/flags.ts", status: "completed" },
  { kind: "execute", title: "npx playwright test", status: "in_progress" },
];

/** What a call that runs wrote last. */
export const NEWEST = [
  "✓ keeps the choice",
  "✓ stays behind its flag",
  "  asks once …",
].join("\n");

const THINKING = [
  "Two settings can share one name. If both keep the plain key, the second one is written over the first. That is what people see.",
  "I could number every key, but then each choice that is stored today is lost. Numbering from the second one keeps the first as it is, so what people chose still holds.",
  "Where should the count live? If the page keeps it, the list counts again and could disagree. If the function that makes the key keeps it, everybody gets the same answer. It has to be passed in, so that two pages never share one.",
  "The helper found two readers: the settings screen and its list. Both read the key from the setting, so neither needs a change.",
  "So: one function, one count for each page, and a number from the second on. I write the test first.",
];

/** A turn in which the agent thinks at this moment, after it thought and worked. */
function thinkingNow(turn: ConversationTurnView): ConversationTurnView {
  const { seq } = turn.turn;
  const from = Date.parse(BOARD_THIRD_TURN);
  const at = (second: number) => new Date(from + second * 1000).toISOString();
  const thought = (
    after: string,
    [begun, endedAt]: readonly [number, number | undefined],
  ): ConversationEntryView => ({
    type: "thinking",
    at: at(begun),
    newest: after,
    ...(endedAt !== undefined && { endedAt: at(endedAt) }),
  });
  const calls = [
    { kind: "read", title: "Read src/flags.ts" },
    { kind: "read", title: "Read src/settings/index.ts" },
    { kind: "search", title: 'grep "pushOptIn" src' },
    { kind: "execute", title: "npm test" },
  ].map(
    (made, place): ConversationEntryView => ({
      type: "call",
      n: place + 1,
      at: at(6 + place),
      call: {
        ...made,
        turn: seq,
        n: place + 1,
        status: "completed",
        at: at(6 + place),
        endedAt: at(7 + place),
      },
    }),
  );
  return {
    ...turn,
    entries: [
      thought(THINKING[0] ?? "", [0, 6]),
      ...calls,
      thought(THINKING.join("\n\n"), [10, undefined]),
    ],
  };
}

const kept = ({ turn, event }: ConversationTurnView, talk?: MadeTalk) => ({
  turn,
  ...(event !== undefined && { event }),
  entries: talk?.entries ?? [],
});

/** The turns of the visit's conversation, and the answers for what they hold. */
export function madeTurns(task: string, live: boolean, thinks = false) {
  const pieces = piecesOf(live ? BOARD_RUNNING : BOARD_DONE, { running: live });
  const [first, second, third] = talkOf(pieces);
  if (first === undefined || second === undefined || third === undefined)
    throw new Error("the made-up visit has three turns");
  first.entries = [
    { kind: "read", title: "Read src/flags.ts" },
    { kind: "execute", title: "npm ci" },
  ].map((made, at) => ({
    type: "call",
    n: at + 1,
    call: { ...made, turn: first.turn.seq, n: at + 1, status: "completed" },
  }));
  const talks = [new MadeTalk(task, second), new MadeTalk(task, third)];
  const [kinds, wrong] = talks;
  if (kinds !== undefined) everyKind(kinds);
  if (wrong !== undefined && !live) goingWrong(wrong);
  const going: ConversationTurnView = {
    turn: third.turn,
    entries: RUNNING_CALLS.map((made, at) => ({
      type: "call",
      n: at + 1,
      call: {
        turn: third.turn.seq,
        n: at + 1,
        kind: "other",
        title: "",
        at: BOARD_THIRD_TURN,
        ...(made.status === "completed"
          ? { endedAt: BOARD_THIRD_TURN }
          : { output: NEWEST }),
        ...made,
      },
    })),
  };
  const turns: ConversationTurnView[] = [
    { ...first, notKept: { why: "expired", text: NOT_KEPT.expired } },
    kept(second, kinds),
    live ? (thinks ? thinkingNow(going) : going) : kept(third, wrong),
  ];
  return { turns, contents: talks.flatMap(({ answers }) => answers) };
}

export function answersOf(
  task: string,
  live: boolean,
  thinks = false,
): [string, object][] {
  const { turns, contents } = madeTurns(task, live, thinks);
  return [[`/api/task/${task}/visit/4/conversation`, { turns }], ...contents];
}

/** Each state with its id in the address of the workbench. */
export const TALK_STATES: readonly (readonly [string, PageState])[] = [
  [
    "visit-talk-kinds",
    talkState(
      "A conversation with every kind of result",
      false,
      answersOf("t-depth3", false),
    ),
  ],
  [
    "visit-talk-writes",
    talkState(
      "A conversation in which a command writes",
      true,
      answersOf("t-depth2", true),
    ),
  ],
  [
    "visit-talk-thinks",
    talkState(
      "A conversation in which the agent thinks",
      true,
      answersOf("t-depth2", true, true),
    ),
  ],
  [
    "stage-thinks",
    talkState(
      "Running: the opened stage quotes its agent's last thought",
      true,
      answersOf("t-depth2", true, true),
      "",
    ),
  ],
];
