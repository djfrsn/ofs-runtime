// The entry point: gives the plugin the machine's clock and network. Everything else starts in
// outcomes.js, which the tests give a clock of their own and recorded answers.
import { definePlugin } from "ofs-runtime/plugin-sdk";
import { outcomes } from "./outcomes.js";

export default definePlugin({
  activate: (ctx) => outcomes(ctx, { now: Date.now, fetch }),
});
