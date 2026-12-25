/**
 * The pages that are built. A page is a folder beside this file that nothing else reaches into
 * (docs/design/language.md, "Adding a page"): its `page.ts` exports its entry as `PAGE`, and every
 * such file is found here, so a page adds no line to a list. Its code is loaded when it is opened.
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
  /** Its identifier, where that is not its label: the title of it. */
  readonly known?: string | undefined;
  /** The address it leads to. */
  readonly to?: string;
}

/** What the module of a page exports. The frame draws the title, and these two with it. */
export interface PageModule {
  readonly Page: ComponentType<PageProps>;
  /** One line under the title: what the page is about. */
  readonly about?: string;
  /** That line where it depends on what the page reads: it draws the line, in place of `about`. */
  readonly About?: ComponentType;
  /** What stands beside the title. */
  readonly Action?: ComponentType;
  /** What the page has in the top bar, between where the reader is and the runner. */
  readonly Top?: ComponentType;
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

/** What `page.ts` of a page's folder exports as `PAGE`: what the frame knows before the code is loaded. */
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

/** The entry of each folder: small, and with no import but the one that loads the page. */
const FOUND = import.meta.glob<PageEntry>("./*/page.ts", {
  eager: true,
  import: "PAGE",
});

export const BUILT_PAGES: readonly PageEntry[] = Object.values(FOUND);
