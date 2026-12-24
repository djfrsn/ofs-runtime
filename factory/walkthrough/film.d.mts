import type { Page } from "playwright";

/** The size of the page in the recording. */
export const SIZE: { width: number; height: number };

/** Takes a page's pictures one after another, each at its own time of the page's clock. */
export class Film {
  constructor(
    page: Page,
    options: { rate: number; dir: string; ends: number },
  );
  count: number;
  dropped: number;
  start(): Promise<void>;
  run(seconds: number): Promise<void>;
}
