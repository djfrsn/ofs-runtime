/** The entry of this page: the registry finds it here (`../registry.ts`). */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "workers",
  places: true,
  load: () => import("./workers.tsx"),
};
