/**
 * The entry of this page: the registry finds it here (`../registry.ts`). It is the page of one task
 * of the list, so it has the list's id and says of what it is.
 */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "tasks",
  of: "task",
  load: () => import("./task.tsx"),
};
