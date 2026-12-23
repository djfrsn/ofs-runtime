// One declaration of each kind. The host stores them; it does not call the two functions yet.
import { definePlugin } from "ofs-runtime/plugin-sdk";

export default definePlugin({
  activate(ctx) {
    ctx.events.subscribe("task.ended", (event) => {
      console.error(`${ctx.factory.name}: ${event.type}`);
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
