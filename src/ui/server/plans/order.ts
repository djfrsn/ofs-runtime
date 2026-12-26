/** The order of work a person writes in `next.yaml`, beside the plans: lanes with keys of their tasks. */
import { isNode, LineCounter, parseDocument } from "yaml";
import { z } from "zod";
import { setIf } from "../api/lenient-fields.js";
import { list, mappingIn, text } from "./mapping.js";
import type { OrderProblem } from "./types.js";

export const ORDER_FILE = "next.yaml";

const OrderFile = z.object({
  lanes: z
    .array(
      z.object({
        lane: z.string(),
        tasks: list(
          z.union([
            z.string().transform((key) => ({ key, on: undefined })),
            z.object({ key: z.string(), on: text }),
          ]),
        ),
      }),
    )
    .nullable()
    .transform((found) => found ?? []),
});

export type OrderLane = z.infer<typeof OrderFile>["lanes"][number];
export type Order = { lanes: OrderLane[] } | { problem: OrderProblem };

/** The line of what stands at a path, or of the nearest thing around it. */
function lineAt(
  content: string,
  path: readonly PropertyKey[],
): number | undefined {
  const counter = new LineCounter();
  const doc = parseDocument(content, { lineCounter: counter });
  for (let at = path; at.length > 0; at = at.slice(0, -1)) {
    const node = doc.getIn(at, true);
    if (isNode(node) && node.range) return counter.linePos(node.range[0]).line;
  }
  return undefined;
}

/** `planned`: the keys of every plan; `allRead`: no plan's file is missing among them. */
export function orderIn(
  content: string,
  planned: ReadonlySet<string>,
  allRead: boolean,
): Order {
  const problem = (
    reason: string,
    at: readonly PropertyKey[] = [],
    key?: string,
  ): Order => {
    const found: OrderProblem = { file: ORDER_FILE, reason };
    setIf(found, "line", lineAt(content, at));
    setIf(found, "key", key);
    return { problem: found };
  };
  const read = mappingIn(ORDER_FILE, content);
  if ("reason" in read) return { problem: { file: ORDER_FILE, ...read } };
  const parsed = OrderFile.safeParse(read.data);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    const path = issue?.path ?? [];
    return problem(`${path.join(".")}: ${issue?.message}`, path);
  }
  const { lanes } = parsed.data;
  const named = new Set<string>();
  for (const [lane, { tasks }] of lanes.entries())
    for (const [task, { key }] of tasks.entries()) {
      const at = ["lanes", lane, "tasks", task, "key"];
      if (!planned.has(key))
        return problem(
          allRead ? "isn’t in the plan" : "isn’t in a plan that can be read",
          at,
          key,
        );
      if (named.has(key)) return problem("is in the order twice", at, key);
      named.add(key);
    }
  return { lanes };
}
