/** What a task's workers told about their work, and its place in the queue (`told.ts`, `queue-place.ts`). */

/** The summary the last stage that wrote one left, in full. */
export interface TaskSummaryView {
  stage: string;
  at: string;
  /** Markdown, as the worker wrote it. */
  text: string;
}

/** One thing that slowed an agent of the task down (docs/complaints.md), in its own words. */
export interface TaskComplaintView {
  id: string;
  stage?: string;
  what: string;
  how: string;
  /** What it cost: minutes, turns or runs, in words. */
  cost: string;
}

/** The place of a queued task among the queued tasks of its factory. */
export interface TaskQueueView {
  /** From 1. */
  position: number;
  of: number;
  /** The task that goes first; absent for the first one. */
  first?: { id: string; title: string; name?: string; ticket?: string };
}

export interface TaskTold {
  /** Of a completed task; absent when no stage of it wrote one. */
  summary?: TaskSummaryView;
  /** Oldest first; absent while there are none. */
  complaints?: TaskComplaintView[];
  /** Of a queued task alone. */
  queue?: TaskQueueView;
}
