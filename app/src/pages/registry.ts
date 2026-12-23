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

/** One step of where the reader is, in the top bar; with `to` it is the way there. */
interface Crumb {
  readonly label: string;
  readonly to?: string;
}

/** What the module of a page exports. The frame draws the title, and these two with it. */
export interface PageModule {
  readonly Page: ComponentType<PageProps>;
  /** One line under the title: what the page is about. */
  readonly about?: string;
  /** What stands beside the title. */
  readonly Action?: ComponentType;
  /**
   * Where the reader is, after the factory, in place of the name the frame has for the page. The
   * top bar calls it while it draws, so it may read what the page reads.
   */
  readonly crumbs?: (props: PageProps) => readonly Crumb[];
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
  { id: "tasks", load: () => import("./tasks/tasks.tsx") },
  { id: "tasks", of: "task", load: () => import("./task/task.tsx") },
  { id: "improvement", load: () => import("./improvement/improvement.tsx") },
];
