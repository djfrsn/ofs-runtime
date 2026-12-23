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
}

export interface PageEntry {
  readonly id: PageId;
  /**
   * The page of one task of the list (`/<factory>/tasks/<task>`), and not the list. Such a page
   * draws its own heading: the name of the task, with the way back over it.
   */
  readonly of?: "task";
  readonly load: () => Promise<PageModule>;
}

export const BUILT_PAGES: readonly PageEntry[] = [
  { id: "dashboard", load: () => import("./dashboard/dashboard.tsx") },
  { id: "tasks", of: "task", load: () => import("./task/task.tsx") },
];
