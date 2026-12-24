/** The entry of this page: the registry finds it here (`../registry.ts`). */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "all-tasks",
  load: () => import("./all-tasks.tsx"),
};
