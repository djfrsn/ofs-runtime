/**
 * The pages that are built, one line each. A page is a folder beside this file that nothing else
 * reaches into (docs/design/language.md, "Adding a page"). Its code is loaded when it is opened.
 */
import type { ComponentType } from "react";
import type { PageId } from "../shell/address.ts";

/** Where the reader is. What else a page needs it takes from the services of the frame. */
export interface PageProps {
  readonly factory: string;
  readonly task?: string | undefined;
  readonly event?: string | undefined;
}

/** What the module of a page exports. The frame draws the title, and these two with it. */
export interface PageModule {
  readonly Page: ComponentType<PageProps>;
  /** One line under the title: what the page is about. */
  readonly about?: string;
  /** What stands beside the title. */
  readonly Action?: ComponentType;
  /**
   * The page takes the whole page area, to its edges, and scrolls what is in it by itself: a
   * drawing with a panel beside it. Its title is then read from the top bar, and is not drawn.
   */
  readonly fill?: boolean;
}

export interface PageEntry {
  readonly id: PageId;
  readonly load: () => Promise<PageModule>;
  /** The page draws its own title, so the frame draws none over it. */
  readonly bare?: true;
}

export const BUILT_PAGES: readonly PageEntry[] = [
  { id: "dashboard", load: () => import("./dashboard/dashboard.tsx") },
  { id: "metrics", load: () => import("./metrics/metrics.tsx") },
  {
    id: "new-task",
    load: () => import("./new-task/new-task.tsx"),
    bare: true,
  },
  { id: "tasks", load: () => import("./tasks/tasks.tsx") },
  { id: "improvement", load: () => import("./improvement/improvement.tsx") },
  { id: "blueprint", load: () => import("./blueprint/blueprint.tsx") },
];
