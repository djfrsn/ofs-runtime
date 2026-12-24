// One declaration of each kind. The host delivers the events, runs the job when it is due, keeps the
// view the job answers with, for the control room to show, and makes the numbers of the two
// measures. The job reads back the observations the host kept, and greets with the word a person set.
import { definePlugin } from "ofs-runtime/plugin-sdk";

const GREETING = {
  id: "example.hello/greeting",
  attach: "factory",
  title: "Greeting",
  components: 0,
};

/** A count that is summed, and one part of each day's bar in the chart it names. */
const GREETED = {
  id: "example.hello/greeted",
  label: "Tasks greeted",
  about: "Tasks that ended and were said hello to, each once.",
  unit: "count",
  aggregate: "sum",
  group: "Greetings",
  splits: ["worker", "model"],
  stack: "Greetings",
};

/** A share of tasks: 1 for one that counts and 0 for one that does not. */
const COMPLETED = {
  id: "example.hello/completed",
  label: "Greeted on completion",
  about: "Of the tasks that were greeted, the share that had completed.",
  unit: "share",
  aggregate: "share",
  better: "up",
  group: "Greetings",
  splits: ["worker", "model"],
};

/** A measure's record for the task of an event: a later one for the same task replaces it. */
const measured = (measure, event, says) => ({
  record: "measure",
  measure: measure.id,
  task: event.task.id,
  time: event.time,
  ...says,
});

/** How many observations of a kind the host keeps of this plugin, read a page at a time. */
async function countOf(records, kind) {
  let count = 0;
  let cursor;
  do {
    const page = await records.read({ kind, cursor });
    count += page.records.length;
    cursor = page.next;
  } while (cursor !== undefined);
  return count;
}

export default definePlugin({
  activate(ctx) {
    // What a handler returns is kept by the host. The observation goes on the task's timeline, and
    // its id is the event's, so the same event delivered twice leaves one row.
    ctx.events.subscribe("task.ended", (event) => [
      {
        record: "observation",
        id: event.id,
        task: event.task.id,
        time: event.time,
        kind: "hello.ended",
        status: event.outcome === "completed" ? "good" : "warning",
        text: `hello from ${ctx.factory.name}: the task ${event.outcome}`,
      },
      measured(GREETED, event, { value: 1 }),
      measured(COMPLETED, event, {
        value: event.outcome === "completed" ? 1 : 0,
      }),
    ]);
    // An experimental type: the manifest asks for it with "experimental": true. The task has not
    // ended, so whether it completes is not known, which is not the same as 0.
    ctx.events.subscribe("gate.opened", (event) => {
      console.error(`${ctx.factory.name}: the gate ${event.gate} waits`);
      return measured(COMPLETED, event, {
        unknown: "the task waits at a gate",
      });
    });
    // The process ends after the job, so what the next run needs to know is its checkpoint: here
    // how often it greeted. The first run gets null.
    ctx.jobs.register({
      id: "greet",
      interval: "15m",
      run: async (checkpoint) => {
        const greeted = (checkpoint?.greeted ?? 0) + 1;
        const ended = await countOf(ctx.records, "hello.ended");
        // What a person set with ofs plugin set, or the manifest's default.
        const { greeting } = ctx.settings;
        const text = `${greeting}, ${ctx.factory.name}: greeting number ${greeted}, tasks ended: ${ended}`;
        return {
          records: [
            {
              record: "view",
              time: new Date().toISOString(),
              view: { ...GREETING, body: [{ type: "text", text }] },
            },
          ],
          checkpoint: { greeted },
        };
      },
    });
    ctx.views.register(GREETING);
    ctx.measures.register(GREETED);
    ctx.measures.register(COMPLETED);
  },
});
