/**
 * The entry of this page: the registry finds it here (`../registry.ts`). The page has places of its
 * own: a group of settings (`/settings/agents`) and one section of it (`/settings/app/appearance`).
 */
import type { PageEntry } from "../registry.ts";

export const PAGE: PageEntry = {
  id: "settings",
  places: true,
  load: () => import("./settings.tsx"),
};
