// One declaration of each kind. The host delivers the events, runs the job when it is due and keeps
// the view the job answers with, for the control room to show. The job reads back the observations
// the host kept, and greets with the word a person set.
import { definePlugin } from "ofs-runtime/plugin-sdk";

const GREETING = {
  id: "example.hello/greeting",
  attach: "factory",
  title: "Greeting",
  components: 0,
};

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
    // What a handler returns is kept by the host, on the task's timeline. The record's id is the
    // event's, so the same event delivered twice leaves one row.
    ctx.events.subscribe("task.ended", (event) => ({
      record: "observation",
      id: event.id,
      task: event.task.id,
      time: event.time,
      kind: "hello.ended",
      status: event.outcome === "completed" ? "good" : "warning",
      text: `hello from ${ctx.factory.name}: the task ${event.outcome}`,
    }));
    // An experimental type: the manifest asks for it with "experimental": true.
    ctx.events.subscribe("gate.opened", (event) => {
      console.error(`${ctx.factory.name}: the gate ${event.gate} waits`);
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
  },
});
