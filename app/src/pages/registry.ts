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

export interface PageEntry {
  readonly id: PageId;
  readonly load: () => Promise<{ readonly Page: ComponentType<PageProps> }>;
}

export const BUILT_PAGES: readonly PageEntry[] = [
  { id: "dashboard", load: () => import("./dashboard/dashboard.tsx") },
];
