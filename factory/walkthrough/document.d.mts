import type { Walkthrough } from "./steps.mjs";

/** The largest document that is written, in bytes. */
export const LARGEST: number;

/** What was made of a walkthrough: the steps with the time each begins, and the files. */
export interface Told {
  kind: Walkthrough["kind"];
  steps: (Walkthrough["steps"][number] & { at?: number; picture?: string })[];
  commit: string;
  base?: string;
  notes?: string[];
  by?: string;
  rate?: number;
  pictures?: number;
  dropped?: number;
  seconds?: number;
  videos?: { file: string; type: string; rate: number; slower: number }[];
  stills?: { address: string; before: string; after: string }[];
}

/** The document, with as much of what was made as fits in it. */
export function documentOf(told: Told): string;
