/** The work of `ofs queue`; `src/cli/commands/queue.ts` declares its commands. */
import { resolve } from "node:path";
import { readAttachments } from "../../documents/files.js";
import { shortId } from "../../exec/ids.js";
import type { Store } from "../../exec/store.js";
import {
  documentText,
  withDocuments,
  withoutDocument,
} from "../../queue/documents.js";
import {
  addDraft,
  commitDraft,
  discardDraft,
  renameDraft,
  seeDraft,
} from "../../queue/drafts.js";
import {
  addTask,
  type Done,
  dropTask,
  laneNamed,
  moveTasks,
  openDraft,
  restoreTask,
  setTask,
  taskNamed,
  type Where,
  type Writer,
} from "../../queue/edits.js";
import { queueYaml } from "../../queue/export.js";
import { isAbout } from "../../queue/history.js";
import { type Import, importInto, readRequests } from "../../queue/import.js";
import {
  addLane,
  deleteLane,
  orderLanes,
  renameLane,
} from "../../queue/lanes.js";
import { machineOf } from "../../queue/lane-views.js";
import { type Queue, QueueError, RESERVED } from "../../queue/model.js";
import { forPerson, pause, putBack } from "../../queue/pause.js";
import { previewOf } from "../../queue/preview.js";
import { readFacts } from "../../queue/read-facts.js";
import { setLaneSlots, setSlots } from "../../queue/slots.js";
import { queueView } from "../../queue/view.js";
import {
  type ChangeKind,
  changeQueue,
  endEditing,
  markSeen,
  undoChange,
  type Writing,
  type Written,
} from "../../queue/write.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { unlinkedFolder } from "../../registry/git.js";
import { selectFactory } from "../../registry/registry.js";
import { commandActor } from "../../runtime/actor.js";
import { agentSession } from "../../runtime/agent-marker.js";
import { runLimits } from "../../runtime/factory-slots.js";
import { readPlans, readTips } from "../../ui/server/plans/read.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withReadHome } from "../read-home.js";
import { json, withRuntime } from "../shared.js";
import {
  contentIn,
  count,
  orNull,
  type QueueFlags,
  targetIn,
  whereIn,
} from "./queue-options.js";
import {
  changeJson,
  draftText,
  historyText,
  listText,
  taskText,
  writtenText,
} from "./queue-text.js";

/** One command that writes: what was given, and where. */
interface Asked {
  args: readonly string[];
  flags: QueueFlags;
  cwd: string;
  entry: RegisteredFactory;
  writing: Writing;
}

const newId = () => shortId("l");

// ---------------------------------------------------------------------------
// The commands that write
// ---------------------------------------------------------------------------

type Act = (queue: Queue, writer: Writer) => Done;

/** A command that is one change: its kind for the record, and what it does or, with `--dry-run`, would do. */
const change =
  (kind: ChangeKind, actOf: (asked: Asked) => Act) =>
  (asked: Asked): Written => {
    const { flags, writing } = asked;
    if (flags.dryRun !== true) return changeQueue(writing, kind, actOf(asked));
    const { same: _, ...would } = previewOf(
      writing.store,
      writing.facts,
      actOf(asked),
    );
    return would;
  };

function add(asked: Asked, key: string, where: Where): Act {
  const { cwd, flags, writing } = asked;
  const given = contentIn(cwd, flags);
  const documents = withDocuments(
    writing.store,
    readAttachments(cwd, flags.attach ?? []),
  );
  const title = given.title ?? "";
  return (queue, writer) =>
    addTask(queue, writer, key, { ...given, title, documents }, where);
}

const paused = (isPaused: boolean) =>
  change(isPaused ? "pause" : "resume", ({ args: [task], flags: { lane } }) => {
    if (task !== undefined && lane !== undefined)
      throw new QueueError("name a task or --lane, not both");
    const what = {
      ...(task !== undefined && { task }),
      ...(lane !== undefined && { lane }),
    };
    return (queue, writer) => pause(queue, writer, what, isPaused);
  });

async function importAsked(asked: Asked): Promise<Written> {
  const { flags, cwd, entry, writing } = asked;
  const found: Import = {};
  if (flags.fromBranch === true) {
    const folder = unlinkedFolder(entry.path);
    const commit =
      folder === undefined ? undefined : (await readTips(folder)).tips.plans;
    if (folder === undefined || commit === undefined)
      throw new QueueError(
        "the checkout of the factory has no copy of a branch plans: fetch it first",
      );
    found.files = await readPlans(folder, commit);
  }
  if (flags.requests !== undefined)
    found.requests = readRequests(resolve(cwd, flags.requests));
  if (found.files === undefined && found.requests === undefined)
    throw new QueueError(
      "say what to import: --from-branch, --requests <folder> or both",
    );
  const { store, facts } = writing;
  return changeQueue(writing, "import", (queue) =>
    importInto(queue, store, found, { facts, newId }),
  );
}

const WRITES = {
  add: change("add", (asked) =>
    add(asked, asked.args[0] ?? "", whereIn(asked.flags)),
  ),
  set: change("set", (asked) => {
    const given = contentIn(asked.cwd, asked.flags);
    if (Object.keys(given).length === 0)
      throw new QueueError(
        "say what to change: --title, --request, --criteria, …",
      );
    return (queue, writer) =>
      setTask(queue, writer, asked.args[0] ?? "", given);
  }),
  attach: change("set", ({ args: [key = "", ...files], cwd, writing }) => {
    const given = readAttachments(cwd, files);
    return (queue, writer) => {
      const { documents: has } = taskNamed(queue, key);
      const documents = withDocuments(writing.store, given, has);
      return setTask(queue, writer, key, { documents });
    };
  }),
  detach: change(
    "set",
    ({ args: [key = "", name = ""] }) =>
      (queue, writer) => {
        const documents = withoutDocument(key, taskNamed(queue, key), name);
        return setTask(queue, writer, key, { documents });
      },
  ),
  move: change("move", ({ args, flags }) => {
    const target = targetIn(flags);
    return (queue) => moveTasks(queue, [...new Set(args)], target);
  }),
  drop: change(
    "drop",
    ({ args: [key = ""] }) =>
      (queue, writer) =>
        dropTask(queue, writer, key),
  ),
  restore: change(
    "restore",
    ({ args: [key = ""] }) =>
      (queue) =>
        restoreTask(queue, key),
  ),
  putBack: change("put-back", ({ args: [key = ""], writing: { session } }) => {
    if (session !== undefined) throw forPerson(key);
    return (queue) => putBack(queue, key);
  }),
  pause: paused(true),
  resume: paused(false),
  slots: change("slots", ({ args: [what, text], writing: { session } }) => {
    const named = (["total", ...RESERVED] as const).find((one) => one === what);
    if (named === undefined)
      throw new QueueError(
        `slots are of total, ${RESERVED.join(", ")}; a lane's are set with ofs queue lane slots`,
      );
    if (named === "total" && session !== undefined)
      throw new QueueError(
        "how many tasks run at once is for a person to set, because it decides what the machine and the agents' plans are used for at one time; the slots kept for other work and those of the lanes are open to an agent",
      );
    const slots = count(text, "the number of slots");
    return (queue) => {
      const { own, total } = queue;
      setSlots(queue, named, slots);
      const summary = `set the slots of ${named} to ${slots}`;
      if (own || named === "total") return { summary };
      const note = `the factory has a number of slots of its own from now on, ${total}, and no longer shares limits.parallelRuns with other factories`;
      return { summary, notes: [note] };
    };
  }),
  laneAdd: change(
    "add-lane",
    ({ args: [name = ""] }) =>
      (queue) =>
        addLane(queue, name, newId()),
  ),
  laneRename: change(
    "rename-lane",
    ({ args: [lane = "", name = ""] }) =>
      (queue) =>
        renameLane(queue, lane, name),
  ),
  laneDelete: change(
    "delete-lane",
    ({ args: [lane = ""] }) =>
      (queue) =>
        deleteLane(queue, lane),
  ),
  laneOrder: change(
    "order-lanes",
    ({ args }) =>
      (queue) =>
        orderLanes(queue, args),
  ),
  laneSlots: change("slots", ({ args: [name = "", text] }) => {
    const slots = count(text, "the number of slots");
    return (queue) => {
      setLaneSlots(queue, laneNamed(queue, name), slots);
      return { summary: `set the slots of the lane ${name} to ${slots}` };
    };
  }),
  draftNew: change(
    "new-draft",
    ({ args: [name = ""], flags: { about = "" } }) =>
      (queue) =>
        addDraft(queue, name, orNull(about), shortId("d")),
  ),
  draftAdd: change("add", (asked) =>
    add(asked, asked.args[1] ?? "", { draft: asked.args[0] ?? "" }),
  ),
  draftRename: change(
    "rename-draft",
    ({ args: [draft = "", name = ""] }) =>
      (queue) =>
        renameDraft(queue, draft, name),
  ),
  draftCommit: change(
    "commit",
    ({ args: [draft = ""], flags: { lane, front } }) =>
      (queue, writer) =>
        commitDraft(queue, writer, draft, {
          ...(lane !== undefined && { lane }),
          front: front === true,
        }),
  ),
  draftDiscard: change(
    "discard-draft",
    ({ args: [draft = ""] }) =>
      (queue, writer) =>
        discardDraft(queue, writer, draft),
  ),
  draftDone: ({ args: [draft = ""], writing }: Asked) =>
    endEditing(writing, (queue) => openDraft(queue, draft)),
  draftSeen: ({ args: [draft = ""], writing }: Asked) =>
    markSeen(writing, (queue) => seeDraft(queue, draft)),
  undo: ({ args: [seq], writing }: Asked) =>
    undoChange(writing, count(seq, "a change")),
  import: importAsked,
};

type Write = keyof typeof WRITES;

// ---------------------------------------------------------------------------
// The commands that read
// ---------------------------------------------------------------------------

interface Read {
  args: readonly string[];
  flags: QueueFlags;
  entry: RegisteredFactory;
  store: Store | undefined;
  /** The whole queue, read when it is asked for. */
  view(): Promise<ReturnType<typeof queueView>>;
}

/** What a command prints: the text, and what `--json` gives in its place. */
interface Shown {
  text: string;
  value: object;
}

/** Changes `ofs queue history` lists when no number is given. */
const HISTORY = 30;

const READS = {
  list: async ({ entry, view }: Read): Promise<Shown> => {
    const value = await view();
    return { text: listText(entry.name, value), value };
  },
  show: async ({
    args: [key = ""],
    flags,
    store,
    view,
  }: Read): Promise<Shown> => {
    const queue = await view();
    const value = queue.tasks.find((task) => task.key === key);
    if (value === undefined)
      throw new QueueError(`no task ${key} is in the queue or in a draft`);
    if (flags.document === undefined)
      return {
        text: taskText(queue, value),
        value: { version: queue.version, ...value },
      };
    const document = value.documents.find(
      ({ name }) => name === flags.document,
    );
    if (document === undefined || store === undefined)
      throw new QueueError(`${key} has no document ${flags.document}`);
    const text = documentText(store, document);
    return { text, value: { ...document, text } };
  },
  draftShow: async ({ args: [name = ""], view }: Read): Promise<Shown> => {
    const queue = await view();
    const value = queue.drafts.find(
      (one) => one.name === name || one.id === name,
    );
    if (value === undefined) throw new QueueError(`no open draft ${name}`);
    const tasks = value.tasks.flatMap(
      (key) => queue.tasks.find((task) => task.key === key) ?? [],
    );
    return {
      text: draftText(queue, value),
      value: { version: queue.version, ...value, tasks },
    };
  },
  history: async ({
    args: [key],
    flags: { limit },
    store,
  }: Read): Promise<Shown> => {
    const last = limit === undefined ? HISTORY : count(limit, "--limit");
    const all = store?.queue.changes() ?? [];
    const changes = all
      .filter((one) => key === undefined || isAbout(one, key))
      // From 0 on it is all of them.
      .slice(-last);
    return {
      text: historyText(changes),
      value: { changes: changes.map(changeJson) },
    };
  },
  export: async ({ view }: Read): Promise<Shown> => {
    const value = await view();
    return { text: queueYaml(value), value };
  },
};

export type QueueCall = Write | keyof typeof READS;

const isRead = (call: QueueCall): call is keyof typeof READS => call in READS;

export function queueAction(
  context: CliContext,
  call: QueueCall,
  args: readonly string[],
  flags: QueueFlags,
): Promise<void> {
  const { io } = context;
  const notice = (line: string) => io.stderr(`${line}\n`);
  if (isRead(call))
    return withReadHome(context, flags.factory, async (entry, home) => {
      const store = home.storeOrNone(entry);
      const { limits } = home.config();
      const view = async () =>
        queueView(
          store,
          await readFacts({ entry, store, limits }, notice),
          machineOf(
            home.machine(),
            entry,
            store,
            runLimits(home.config(), (one) => home.tryStore(one)),
          ),
        );
      const { text, value } = await READS[call]({
        args,
        flags,
        entry,
        store,
        view,
      });
      if (flags.json === true) json(io, value);
      else io.stdout(text);
      return EXIT.ok;
    });
  return withRuntime(context, async (runtime) => {
    const { env, cwd } = runtime;
    const entry = await selectFactory({
      cwd,
      env,
      ...(flags.factory !== undefined && { factory: flags.factory }),
    });
    const store = runtime.store(entry);
    const writing: Writing = {
      store,
      actor: commandActor(runtime),
      session: agentSession(env),
      from: flags.from === undefined ? undefined : count(flags.from, "--from"),
      facts: await readFacts(
        { entry, store, limits: runtime.config().limits },
        notice,
      ),
    };
    const written = await WRITES[call]({ args, flags, cwd, entry, writing });
    if (flags.json === true) json(io, written);
    else io.stdout(writtenText(written));
    return EXIT.ok;
  });
}
