import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { markReading } from "./reading.ts";

test("the root says that a read is under way, for as long as one is", async () => {
  const client = new QueryClient();
  const root = document.createElement("div");
  const stop = markReading(client, root);
  expect(root.hasAttribute("data-reading")).toBe(false);
  const answers: ((value: number) => void)[] = [];
  const held = () => new Promise<number>((resolve) => answers.push(resolve));
  const first = client.fetchQuery({ queryKey: ["a"], queryFn: held });
  const second = client.fetchQuery({ queryKey: ["b"], queryFn: held });
  expect(root.getAttribute("data-reading")).toBe("");
  answers[0]?.(1);
  await first;
  // One of the two is still awaited.
  expect(root.hasAttribute("data-reading")).toBe(true);
  answers[1]?.(2);
  await second;
  expect(root.hasAttribute("data-reading")).toBe(false);

  // Stopped, it says nothing more, also while a read is under way.
  const third = client.fetchQuery({ queryKey: ["c"], queryFn: held });
  expect(root.hasAttribute("data-reading")).toBe(true);
  stop();
  expect(root.hasAttribute("data-reading")).toBe(false);
  answers[2]?.(3);
  await third;
  expect(root.hasAttribute("data-reading")).toBe(false);
});
