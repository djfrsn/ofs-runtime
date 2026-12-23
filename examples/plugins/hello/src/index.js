// One declaration of each kind. The host delivers the events; it does not run the job or show the
// view yet.
import { definePlugin } from "ofs-runtime/plugin-sdk";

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
    ctx.jobs.register({
      id: "greet",
      interval: "15m",
      run: () => console.error(`hello, ${ctx.factory.name}`),
    });
    ctx.views.register({
      id: "example.hello/greeting",
      attach: "task",
      title: "Greeting",
      components: 0,
    });
  },
});
