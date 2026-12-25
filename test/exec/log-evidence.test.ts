/** Text of other tasks' logs in a request, and finding it again in what leaves the machine. */
import { describe, expect, it } from "vitest";
import {
  heldIn,
  logTextOf,
  marked,
  publicEvents,
  withoutLogText,
} from "../../src/exec/log-evidence.js";
import { present } from "../runtime/helpers.js";

const SAID =
  "TypeError: cannot read the width of a missing panel in the lower drawer\nat src/panels/drawer-width.test.ts\nCustomer Norling missing\nDrawer Oak/Pine gone\nrenderLowerDrawer\nok\nMissing customers/norling.json\nCustomerAuthorizationException\nread_lower_drawer\nLedgerReconciliationException: no rows\nnorling-ledger.json\nError: cannot find module 'stock/crates.json' from the depot";
const REMOVED = "[text of another task's log, kept on this machine]";
const OWN = "> a quote of the automation's own, long enough to be a line";

const created = (evidence?: string[]) => [
  {
    type: "task.created",
    payload: {
      request: `Fix it.\n${OWN}\n- e-1: check-failed unit\n${marked(SAID)}`,
      trigger: { automation: "repair", key: "p-1", evidence },
    },
  },
];
const log = present(logTextOf(created(["e-1"])), "the text of the log");

describe("text of another task's log", () => {
  it("is none for a task no watch started", () => {
    const events = created();
    expect(logTextOf(events)).toBeUndefined();
    expect(withoutLogText(undefined, SAID)).toBe(SAID);
    expect(publicEvents(events)).toBe(events);
  });

  it("is found with other case, quotes, entities and line breaks", () => {
    for (const text of [
      "It failed: typeerror, CANNOT read the `width` of a missing panel in it",
      "TypeError: cannot read&#58; the width of a missing panel",
      "typeerror cannot read the width\n * of a missing panel in the lower",
      "The check reported Customer Norling missing",
      "The check reported customer\nNorling missing today",
      "It says that drawer oak/pine gone is the cause",
      "The check reported Missing customers/norling.json",
      "It cannot find module `stock/crates.json`",
      "It threw LedgerReconciliationException: no rows",
    ])
      expect(heldIn(log, text), text).toBeDefined();
  });

  it("is not a file's name, a single word or the automation's own text", () => {
    for (const text of [
      "src/panels/drawer-width.test.ts",
      "ok",
      "a missing panel",
      "export function renderLowerDrawer() {",
      "Adds customers/norling.json and norling-ledger.json",
      "reads from stock/crates.json",
      "throw new CustomerAuthorizationException(user)",
      "catches a LedgerReconciliationException",
      "calls read_lower_drawer() first",
      OWN,
    ])
      expect(heldIn(log, text), text).toBeUndefined();
  });

  it("is replaced by the line, and all of a text it runs through", () => {
    const [first = ""] = SAID.split("\n");
    expect(withoutLogText(log, `Before\n${first}\nAfter`)).toBe(
      `Before\n${REMOVED}\nAfter`,
    );
    const wrapped = "cannot read the width of\na missing panel in the lower";
    expect(withoutLogText(log, wrapped)).toBe(REMOVED);
  });

  it("is left out of the request that a published document shows", () => {
    const text = JSON.stringify(publicEvents(created(["e-1"])));
    expect(text).toContain("e-1: check-failed unit");
    expect(text).not.toContain("missing panel");
  });
});
