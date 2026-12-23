/**
 * The entry of this page: the registry finds it here (`../registry.ts`). The page has places of its
 * own, which the parts of its address after its own name.
 */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "automations",
  places: true,
  load: () => import("./automations.tsx"),
};
