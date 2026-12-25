/** What a task is called by the lists that were read. */
import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { listedName } from "./listed-tasks.ts";

/** The answers a client holds, each by its key and when it was read. */
function holding(
  ...answers: readonly [key: string, at: number, answer: unknown][]
) {
  const client = new QueryClient();
  for (const [key, updatedAt, answer] of answers)
    client.setQueryData([key, updatedAt], answer, { updatedAt });
  return client;
}

const row = { id: "t-1", title: "Fix the login" };

test("a task goes by its name, else its ticket, else the first line of its request", () => {
  const inTasks = (
    task: Partial<Record<"id" | "ticket" | "name" | "title", string>>,
  ) =>
    listedName(holding(["tasks", 1, { tasks: [{ id: "t-0" }, task] }]), "t-1");
  expect(inTasks({ ...row, ticket: "X-1", name: "login" })).toBe("login");
  expect(inTasks({ ...row, ticket: "X-1", name: "" })).toBe("X-1");
  expect(inTasks(row)).toBe("Fix the login");
  expect(inTasks({ ...row, id: "t-2" })).toBeUndefined();
});

test("a gate names its task and not itself, in the pages of a list too", () => {
  const gate = { id: "g-1", taskId: "t-1", taskTitle: "Fix the login" };
  const client = holding(["inbox", 1, { pages: [{ open: [gate] }] }]);
  expect(listedName(client, "t-1")).toBe("Fix the login");
});

test("a name goes before a ticket or a request that was read later, and a ticket before a request", () => {
  const ticketed = { tasks: [{ ...row, ticket: "X-1" }] };
  const positions = { positions: [row] };
  const client = holding(["tasks", 1, ticketed], ["blueprint", 2, positions]);
  expect(listedName(client, "t-1")).toBe("X-1");
  client.setQueryData(
    ["frame"],
    { recent: [{ ...row, name: "login" }] },
    { updatedAt: 0 },
  );
  expect(listedName(client, "t-1")).toBe("login");
});

test("of lists that differ the one read last is right, and what is no list is not asked", () => {
  const named = (name: string) => ({ tasks: [{ ...row, name }] });
  const client = holding(
    ["tasks", 1, named("before")],
    ["workers", 3, named("after")],
    ["frame", 2, named("between")],
    ["contributions", 4, named("a plugin's")],
  );
  expect(listedName(client, "t-1")).toBe("after");
});
