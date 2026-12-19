/**
 * The improve loop (docs/improve.md): signals from the event log, patterns and candidates, the
 * loosening check, and proposals. The read functions a view needs are in `read.ts`
 * (`improveReport`, `listProposals`); they write nothing. Starting and dismissing a proposal is
 * human-only and goes through `runtime/human.ts`.
 */
export * from "./settings.js";
export * from "./signals.js";
export * from "./patterns.js";
export * from "./loosen.js";
export * from "./records.js";
export * from "./read.js";
