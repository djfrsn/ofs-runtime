import type { Command } from "commander";
import type { QueueCall } from "../actions/queue.js";
import type { QueueFlags } from "../actions/queue-options.js";
import type { CliCommand } from "../context.js";

const all = (value: string, before: string[] = []): string[] => [
  ...before,
  value,
];
const LANE = "the lane's name";
const DRY_RUN = "say what it would do, and change nothing";

/** The commands that rest on no version: those that read, and an agent's word that it is done. */
const NO_VERSION: readonly QueueCall[] = [
  "list",
  "show",
  "draftShow",
  "history",
  "export",
  "draftDone",
];

/** Declares one command of `ofs queue`; what they all take is added here. */
type Declare = (
  parent: Command,
  words: string,
  about: string,
  call: QueueCall,
) => Command;

/** The options that say what a task is; `add` and `set` take the same. */
function withContent(command: Command): Command {
  return command
    .option("--request <text>", "what the task should do")
    .option("--request-file <file>", "the request as a file, for a long one")
    .option(
      "--criteria <file>",
      "a text file with the acceptance criteria, as ofs run takes it; an empty file takes them away",
    )
    .option(
      "--after <key>",
      'a task it waits for until that has landed; repeatable, "" for none',
      all,
    )
    .option(
      "--files <path>",
      'a path or glob it expects to change; repeatable, "" for none',
      all,
    )
    .option("--branch <name>", "the branch it starts from and lands on")
    .option("--on <machine>", "the machine that does it")
    .option("--feature <label>", "the label it is grouped by")
    .option("--note <text>", "a note for the reader");
}

function declareTasks(queue: Command, declare: Declare): void {
  withContent(
    declare(
      queue,
      "add <key>",
      "Add a task to the end of a lane, or to the Backlog",
      "add",
    ),
  )
    .requiredOption("--title <text>", "what the task is, in a few words")
    .option(
      "--attach <file>",
      "a document (.html, .htm, .md, .txt); repeatable",
      all,
    )
    .option("--lane <lane>", LANE)
    .option("--front", "at the front of the lane")
    .option("--backlog", "into the Backlog");
  withContent(
    declare(
      queue,
      "set <key>",
      'Change what a task says; "" empties a field',
      "set",
    ),
  )
    .option("--title <text>", "what the task is, in a few words")
    .option(
      "--looked-at",
      'its details were read again and still hold: "check again" goes away',
    );
  declare(
    queue,
    "attach <key> <file...>",
    "Attach documents; one of the same name is replaced",
    "attach",
  );
  declare(queue, "detach <key> <name>", "Take a document away", "detach");
  declare(
    queue,
    "move <key...>",
    "Move tasks together, in their lane, to another or in their draft; what has to come along does",
    "move",
  )
    .option("--top", "to the front of where they stand")
    .option("--up", "one step sooner")
    .option("--down", "one step later")
    .option("--end", "to the end of where they stand")
    .option("--before <key>", "in front of this task")
    .option(
      "--lane <lane>",
      "to the end of this lane, or with --front to its front",
    )
    .option("--queue", "to the only lane, or to the queue when it has no lanes")
    .option("--front", "with --lane or --queue: at the front")
    .option("--backlog", "to the Backlog, with what needs them")
    .option("--dry-run", DRY_RUN);
  declare(
    queue,
    "drop <key>",
    "Decide against a queued task, or remove one from its draft",
    "drop",
  );
  declare(
    queue,
    "restore <key>",
    "Bring back a task removed from its draft, or give a changed task its old text back",
    "restore",
  );
  declare(
    queue,
    "put-back <key>",
    "Let a task that failed or was cancelled start again, as a new task",
    "putBack",
  );
  declare(
    queue,
    "pause [key]",
    "Pause the queue, a lane or a task",
    "pause",
  ).option("--lane <lane>", LANE);
  declare(
    queue,
    "resume [key]",
    "Resume the queue, a lane or a task; each only by itself",
    "resume",
  ).option("--lane <lane>", LANE);
}

function declareLanes(queue: Command, declare: Declare): void {
  const lane = queue.command("lane").description("The lanes of the queue");
  declare(lane, "add <name>", "Add a lane at the end", "laneAdd");
  declare(
    lane,
    "rename <lane> <name>",
    "Give a lane another name",
    "laneRename",
  );
  declare(
    lane,
    "delete <lane>",
    "Delete a lane; what waits in it goes to the Backlog",
    "laneDelete",
  );
  declare(
    lane,
    "order <lane...>",
    "Put the lanes in this order; name each once",
    "laneOrder",
  );
  declare(
    lane,
    "slots <lane> <number>",
    "Give a lane so many slots; the others share the rest by their ratio",
    "laneSlots",
  ).option(
    "--with <lane>",
    "only this lane gives or takes the difference, the others keep theirs",
  );
  declare(
    queue,
    "slots <what> <number>",
    "Set the factory's slots (total), or how many of them are kept for benchmarks, automations or repairs",
    "slots",
  );
}

function declareDrafts(queue: Command, declare: Declare): void {
  const draft = queue
    .command("draft")
    .description("Plans that are still being written, in no lane");
  declare(draft, "new <name>", "Make a draft", "draftNew").option(
    "--about <text>",
    "what it is for, in a sentence",
  );
  withContent(
    declare(draft, "add <draft> <key>", "Add a task to a draft", "draftAdd"),
  )
    .requiredOption("--title <text>", "what the task is, in a few words")
    .option(
      "--attach <file>",
      "a document (.html, .htm, .md, .txt); repeatable",
      all,
    );
  declare(
    draft,
    "show <draft>",
    "Show a draft with what is new, changed and removed in it",
    "draftShow",
  );
  declare(
    draft,
    "rename <draft> <name>",
    "Give a draft another name",
    "draftRename",
  );
  declare(
    draft,
    "commit <draft>",
    "Put its tasks at the end of a lane, in their order, and close it",
    "draftCommit",
  )
    .option("--lane <lane>", `${LANE} (default: the only one)`)
    .option("--front", "at the front of the lane")
    .option("--dry-run", DRY_RUN);
  declare(
    draft,
    "discard <draft>",
    "Delete a draft with its tasks",
    "draftDiscard",
  );
  declare(
    draft,
    "done <draft>",
    "An agent says that it is done writing the draft",
    "draftDone",
  );
  declare(
    draft,
    "seen <draft>",
    "Mark what is new, changed and removed as seen",
    "draftSeen",
  );
}

/** `ofs queue <command>`: the tasks that are planned, which `ofs start` starts in their turn (docs/queue.md). */
export const queueCommand: CliCommand = {
  register(program, context) {
    const declare: Declare = (parent, words, about, call) => {
      const command = parent
        .command(words)
        .description(about)
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print as JSON")
        .action(async function (this: Command) {
          const { queueAction } = await import("../actions/queue.js");
          await queueAction(context, call, this.args, this.opts<QueueFlags>());
        });
      if (!NO_VERSION.includes(call))
        command.option(
          "--from <version>",
          "the version of the queue this rests on: refused when it was changed since; required of an agent, but for draft new, draft seen and import",
        );
      return command;
    };
    const queue = program
      .command("queue")
      .description(
        "The tasks that are planned, which ofs start starts in their turn: lanes, the Backlog and drafts",
      );
    declare(
      queue,
      "list",
      "List the lanes, the Backlog and the drafts",
      "list",
    );
    declare(queue, "show <key>", "Show a task in full", "show").option(
      "--document <name>",
      "print the text of this document instead",
    );
    declareTasks(queue, declare);
    declareLanes(queue, declare);
    declareDrafts(queue, declare);
    declare(
      queue,
      "history [key]",
      "List every change, or those of what a task says and where it stands",
      "history",
    ).option(
      "--limit <number>",
      "only the newest so many (default: 30; 0 for all)",
    );
    declare(
      queue,
      "undo <change>",
      "Take back a commit, a move, a removed task, a deleted lane or a discarded draft",
      "undo",
    );
    declare(
      queue,
      "import",
      "Bring plans kept as files into the queue",
      "import",
    )
      .option(
        "--from-branch",
        "plans/*.yaml and next.yaml of the branch plans, as last fetched",
      )
      .option(
        "--requests <folder>",
        "a folder with <name>.md, <name>.criteria.md and <name>.attach/ for the task X-<name>",
      );
    declare(queue, "export", "Print the queue as YAML", "export");
  },
};
