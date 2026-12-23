/**
 * The components the workbench draws, each at `/workbench?section=<id>`. A section is in a file
 * beside its component (`<component>.bench.tsx`), which exports it in `SECTIONS`: every such file
 * of the kit, the frame and the views is found here, so adding a section edits no list. A page's
 * section comes from its folder (`pages/benches.ts`), by the frame's file.
 */
import type { BenchSection } from "./bench.tsx";

const FOUND = import.meta.glob<readonly BenchSection[]>(
  ["../kit/*.bench.tsx", "../shell/*.bench.tsx", "../view/*.bench.tsx"],
  { eager: true, import: "SECTIONS" },
);

/** By `order`, and by id among those of one order or of none: no file decides it by its place. */
export const inOrder = (sections: readonly BenchSection[]) =>
  sections.toSorted(
    (a, b) =>
      (a.order ?? Infinity) - (b.order ?? Infinity) || (a.id < b.id ? -1 : 1),
  );

export const SECTIONS: readonly BenchSection[] = inOrder(
  Object.values(FOUND).flat(),
);
