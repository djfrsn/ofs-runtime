/**
 * What is closed when a made-up task's page opens and is looked at by `task.test.ts`: the page shows
 * the current stage only, and every row of it closed but the newest.
 */
import type { Page } from "playwright";
import { openEarlier } from "./shell-support.js";

/** The states whose words are in a stage before the current one. */
const EARLIER = new Set([
  "step-in-one",
  "step-in-delegate",
  "guarantees-kept",
  "guarantees-sent-back",
  "guarantees-unmeasured",
  "guarantees-unreadable",
  "path-sent-back",
]);

/** The states whose words are in a row that comes closed. */
const IN_A_ROW = new Set([
  "found-no-change",
  "step-in-long",
  "guarantees-sent-back",
  "guarantees-limit",
  "guarantees-unmeasured",
  "guarantees-nothing",
  "guarantees-unreadable",
]);

/** Opens where the words of the state are; of any other state nothing. */
export async function openWordsOf(state: string, page: Page): Promise<void> {
  if (EARLIER.has(state)) await openEarlier(page);
  if (!IN_A_ROW.has(state)) return;
  const rows = page.locator(".ofs-step-in, .ofs-guarantees");
  await rows.first().waitFor();
  const lines = rows.locator("button[aria-expanded=false]");
  // From the last: one that is open is no longer among them.
  for (const line of (await lines.all()).toReversed()) await line.click();
}
