// One declaration of each kind. The host delivers the events, runs the job when it is due and keeps
// the view the job answers with, for the control room to show.
import { definePlugin } from "ofs-runtime/plugin-sdk";

const GREETING = {
  id: "example.hello/greeting",
  attach: "factory",
  title: "Greeting",
  components: 0,
};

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
      run: (checkpoint) => {
        const greeted = (checkpoint?.greeted ?? 0) + 1;
        const text = `hello, ${ctx.factory.name}: greeting number ${greeted}`;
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
