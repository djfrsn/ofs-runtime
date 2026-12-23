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
  /** The parts of the address after the page's own (`/<factory>/<page>/<part>…`). */
  readonly rest?: readonly string[] | undefined;
}

/** One step of where the reader is, after the factory; the last one is where they are. */
export interface Crumb {
  readonly label: string;
  /** The address it leads to. */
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
   * Where the reader is on a page that has places of its own: the steps after the factory's, in
   * the top bar. Where it gives any, the frame draws no title, and the page draws its own. The
   * frame calls it at every drawing of the page, in a component of the page's own, so it may read
   * what the page reads (the name of a task), as a hook does: the same reads at every call.
   */
  readonly crumbs?: (props: PageProps) => readonly Crumb[];
  /**
   * The page takes the whole page area, to its edges, and scrolls what is in it by itself: a
   * drawing with a panel beside it. Its title is then read from the top bar, and is not drawn.
   */
  readonly fill?: boolean;
}

export interface PageEntry {
  readonly id: PageId;
  /**
   * The page of one task of the list (`/<factory>/tasks/<task>`), and not the list. It gives the
   * steps of where the reader is, and so draws its own heading.
   */
  readonly of?: "task";
  /** It has places of its own: further parts of its address name one (`rest`). */
  readonly places?: boolean;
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
  { id: "tasks", of: "task", load: () => import("./task/task.tsx") },
  {
    id: "improvement",
    places: true,
    load: () => import("./improvement/improvement.tsx"),
  },
  { id: "blueprint", load: () => import("./blueprint/blueprint.tsx") },
];
