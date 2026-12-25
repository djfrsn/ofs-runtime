// Keeps one record for each task, which says whether the task waits on a person. The host delivers
// the events and keeps the records. No page shows the view: this example sends no body for it.
import { definePlugin } from "ofs-runtime/plugin-sdk";
import { VIEW, waitOf } from "./waits.js";

export default definePlugin({
  activate(ctx) {
    ctx.events.subscribe("gate.opened", waitOf);
    ctx.events.subscribe("gate.answered", waitOf);
    ctx.events.subscribe("task.ended", waitOf);
    ctx.views.register(VIEW);
  },
});
