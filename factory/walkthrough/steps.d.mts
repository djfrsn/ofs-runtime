/** A part of a page by its role and its name, and the part it is in when one is given. */
export interface Part {
  role: string;
  name: string;
  in?: Part;
}

/** One step as it is played; `missing` says why it is not. */
export interface Step {
  caption: string;
  criterion?: string;
  act?: "open" | "click" | "type" | "press" | "wait";
  address?: string;
  part?: Part;
  text?: string;
  key?: string;
  missing?: string;
}

export interface Walkthrough {
  kind: "standard" | "motion";
  steps: Step[];
  notes: string[];
}

export const MOST_STEPS: number;

/** The walkthrough in one output of an implementer, as it was written. */
export function readWalkthrough<Given>(value: Given): Walkthrough | undefined;

/** The names in an address, from the manifest of the made-up home. */
export function addressIn(
  address: string,
  manifest: {
    factories: Record<string, { id: string }>;
    tasks: Record<string, string>;
    gates: Record<string, string>;
  },
): string;

export function secondsOfStep(count: number): number;
