/** The words of the event of a guarantees checker's findings. */
import { expect, test } from "vitest";
import type { Payload } from "./event-parts.ts";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

const found = (...statuses: string[]) => ({
  name: "check guarantees",
  findings: statuses.map((status) => ({ status })),
  errors: [],
});

/** The words of a run of the checker, and the tone of its row. */
const look = (payload: Payload) => [
  said("findings.recorded", payload).replaceAll(" ,", ","),
  rowOf(event("findings.recorded", payload))?.tone,
];

test("the findings of a guarantees checker are counted, or it says why there are none", () => {
  expect(look(found("kept", "kept"))).toEqual([
    "Guarantees: 2 kept · check guarantees",
    "ok",
  ]);
  expect(look(found("kept", "broken", "error"))).toEqual([
    "Guarantees: 1 kept, 1 broken, 1 with an error · check guarantees",
    "fail",
  ]);
  expect(look(found("error"))[1]).toBe("plain");
  expect(look({ ...found(), errors: ["no such file"] })).toEqual([
    "Guarantees were not checked · check guarantees · no such file",
    "plain",
  ]);
  expect(look({ ...found(), unreadable: "it is not JSON" })).toEqual([
    "Guarantees could not be read · check guarantees · it is not JSON",
    "plain",
  ]);
});
