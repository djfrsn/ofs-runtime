// @module-tag ordinary
/** The one part that draws a worker's icon. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { WORKER_ICONS } from "../../../src/app/worker-icons.ts";
import { WorkerIcon } from "./worker-icon.tsx";

afterEach(cleanup);

const drawn = (icon: string, picture?: string) => {
  const { container } = render(
    <WorkerIcon look={{ icon, picture }} size={16} />,
  );
  const image = container.querySelector("img");
  return [image?.getAttribute("data-icon"), image?.getAttribute("src")];
};

test("every name of the list has its own drawing, and one that is not in it is the robot", () => {
  const all = WORKER_ICONS.map((name) => drawn(name));
  expect(all.map(([name]) => name)).toEqual([...WORKER_ICONS]);
  expect(new Set(all.map(([, source]) => source)).size).toBe(17);
  expect(drawn("rocket")).toEqual(drawn("worker"));
});

test("a worker's own picture is an image by its address", () => {
  expect(drawn("worker", "/api/picture")).toEqual(["own", "/api/picture"]);
});

test("alone it is heard as the worker, beside the name as nothing", () => {
  render(
    <WorkerIcon look={{ icon: "writer" }} size={48} alone="Guide editor" />,
  );
  expect(screen.getByRole("img", { name: "Guide editor" })).toBeDefined();
  cleanup();
  render(<WorkerIcon look={{ icon: "writer" }} size={48} />);
  expect(screen.queryByRole("img")).toBeNull();
});
