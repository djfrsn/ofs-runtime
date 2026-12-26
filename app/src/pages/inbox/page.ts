/**
 * The entry of this page: the registry finds it here (`../registry.ts`). The page has places of its
 * own: a released version that waits, `/<factory>/inbox/<version>`.
 */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "inbox",
  places: true,
  load: () => import("./inbox.tsx"),
};
