/**
 * What a scenario holds the runtime to, as functions of what was seen: the events of a task as
 * `ofs log --json` prints them, and the spans of the witness (`marks.mjs`). Each gives the
 * problems it found as sentences, so an empty list means that the promise was kept.
 */

/**
 * The most that ran at once: at each moment the weights of the open spans are added. A span with
 * no end is left out, because nobody saw how long it ran.
 */
export function mostAtOnce(spans, weightOf = () => 1) {
  const edges = spans
    .filter(({ to }) => to !== undefined)
    .flatMap((span) => [
      { at: span.from, change: weightOf(span) },
      { at: span.to, change: -weightOf(span) },
    ])
    // At the same millisecond an end counts before a begin: the clock cannot tell them apart.
    .toSorted((a, b) => a.at - b.at || a.change - b.change);
  let now = 0;
  let most = 0;
  let at;
  for (const edge of edges) {
    now += edge.change;
    if (now > most) [most, at] = [now, edge.at];
  }
  return { most, at };
}

/** The spans of the tasks' own work: a title is written beside it and holds no run slot. */
export const workSpans = (spans) =>
  spans.filter(({ what }) => what !== "title");

/** One span for each run of a task, from the first thing it started to the last that ended. */
export function taskSpans(spans) {
  const tasks = new Map();
  for (const { task, from, to } of spans) {
    if (to === undefined) continue;
    const span = tasks.get(task) ?? { task, from, to };
    span.from = Math.min(span.from, from);
    span.to = Math.max(span.to, to);
    tasks.set(task, span);
  }
  return [...tasks.values()];
}

/** The runs of a task by its log: from `runner.started` to `runner.stopped`. */
export function runsOf(events) {
  const runs = [];
  for (const { type, time, taskId } of events) {
    const at = Date.parse(time);
    if (type === "runner.started") runs.push({ task: taskId, from: at });
    if (type === "runner.stopped" && runs.length > 0) runs.at(-1).to = at;
  }
  return runs;
}

const count = (events, type) => events.filter((e) => e.type === type).length;

/** How many runs of this task took over from a runner that had died. */
export const takeovers = (events) =>
  events.filter(
    ({ type, payload }) =>
      type === "runner.started" && payload.takeover !== undefined,
  ).length;

/**
 * Which turn an event is about: the same for its start and its end, and for asking it again. A
 * title is of no stage, and one that was cut off is asked for anew in a conversation of its own.
 */
const turnOf = ({ stage, payload }) =>
  payload.kind === "title"
    ? `title in ${payload.sessionKey}, attempt ${payload.attempt}`
    : `${payload.kind} of ${stage}, visit ${payload.visit}, attempt ${payload.attempt}`;

/** Whether the event settles the task's title: a model wrote it, or none could. */
const settlesTitle = ({ type, payload }) =>
  type === "title.failed" ||
  (type === "task.renamed" && payload.writtenBy !== undefined);

/**
 * A turn is done once, is asked again only after a crash, and never after it was done. A title is
 * not asked for again once it is settled, whatever crashed.
 */
export function turnProblems(task, events) {
  const problems = [];
  const started = new Map();
  const done = new Set();
  let titleSettled = false;
  for (const event of events) {
    if (settlesTitle(event)) titleSettled = true;
    if (event.type === "turn.started") {
      const turn = turnOf(event);
      started.set(turn, (started.get(turn) ?? 0) + 1);
      if (done.has(turn))
        problems.push(`${task}: ${turn} was asked again after it was done`);
    }
    if (event.type === "turn.completed") {
      const turn = turnOf(event);
      if (done.has(turn)) problems.push(`${task}: ${turn} was done twice`);
      if (titleSettled && event.payload.kind === "title")
        problems.push(`${task}: ${turn} was asked after the title was settled`);
      done.add(turn);
    }
  }
  const allowed = 1 + takeovers(events);
  for (const [turn, times] of started) {
    if (!done.has(turn))
      problems.push(`${task}: ${turn} was asked and is not in the log as done`);
    if (times > allowed)
      problems.push(
        `${task}: ${turn} was asked ${times} times with ${allowed - 1} crashes`,
      );
  }
  return problems;
}

/** How often a title is asked for at most, and how many one process has written at once (docs/cli.md). */
const TITLE_ASKS = 2;
const TITLES_AT_ONCE = 2;

/**
 * The agents a task was worked on by, where nothing crashed: asked once for each of its `turns`,
 * and for its title by one agent at most, which is asked once more after a bad answer. `prompts`
 * are what `promptsByTask` holds for the task.
 */
export function askedProblems(task, prompts, spans, turns) {
  const problems = [];
  const { agent = [], title = [] } = prompts ?? {};
  if (agent.length !== turns)
    problems.push(
      `${task}: its agents were asked ${agent.length} times, not ${turns}`,
    );
  if (title.length > TITLE_ASKS)
    problems.push(
      `${task}: its title was asked for ${title.length} times, more than ${TITLE_ASKS}`,
    );
  const writers = spans.filter(
    (span) => span.task === task && span.what === "title",
  ).length;
  if (writers > 1)
    problems.push(`${task}: ${writers} agents wrote its title, not one`);
  return problems;
}

/**
 * One process has a task's title written by one agent at most. After a crash the next process may
 * ask for it anew, so this holds where runners are killed too.
 */
export function titleAgainProblems(task, spans) {
  const titles = spans.filter(
    (span) => span.task === task && span.what === "title",
  );
  return [...Map.groupBy(titles, ({ runner }) => runner)].flatMap(
    ([runner, own]) =>
      own.length > 1
        ? [
            `${task}: process ${runner} had its title written by ${own.length} agents, not one`,
          ]
        : [],
  );
}

/** No process has more titles written at once than it may. */
export function titleLimitProblems(spans) {
  const titles = spans.filter(({ what }) => what === "title");
  return [...Map.groupBy(titles, ({ runner }) => runner)].flatMap(
    ([runner, own]) => {
      const { most } = mostAtOnce(own);
      return most > TITLES_AT_ONCE
        ? [
            `process ${runner} had ${most} titles written at once, over the limit of ${TITLES_AT_ONCE}`,
          ]
        : [];
    },
  );
}

/**
 * Holds the checks and commands the witness saw for a task against its log: each is logged as
 * done once, was seen to its end at least once, and began no more often than there were crashes
 * and retries by a person.
 */
export function commandProblems(task, events, spans) {
  const problems = [];
  const allowed =
    1 +
    takeovers(events) +
    count(events, "task.retried") +
    count(events, "task.reopened");
  for (const [what, type] of [
    ["check", "check.ran"],
    ["command", "command.ended"],
  ]) {
    const seen = spans.filter(
      (span) => span.task === task && span.what === what,
    );
    const whole = seen.filter(({ to }) => to !== undefined).length;
    const logged = count(events, type);
    if (logged !== 1)
      problems.push(
        `${task}: its log holds ${logged} ends of its ${what}, not 1`,
      );
    if (whole < 1) problems.push(`${task}: its ${what} never ran to its end`);
    if (seen.length > allowed)
      problems.push(
        `${task}: its ${what} was started ${seen.length} times with ${allowed - 1} crashes and retries`,
      );
    if (mostAtOnce(seen).most > 1)
      problems.push(`${task}: its ${what} ran twice at the same time`);
  }
  return problems;
}
