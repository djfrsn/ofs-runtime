/** The answer of `GET /api/task/<id>/elapsed` (`elapsed.ts`): where a task's time went. */
import type { StretchGroup, StretchKind } from "../../../exec/stretches.js";

interface StretchView {
  kind: StretchKind;
  /** What the kind is part of: work, waiting, or the setup on its own. */
  group: StretchGroup;
  /** ISO 8601. */
  start: string;
  /** Absent on the last stretch of a task whose time goes on: it has begun and has no end. */
  ms?: number;
}

interface AttemptElapsedView {
  attempt: number;
  /** The sum of its stretches; one without an end is counted to `now`. */
  ms: number;
  stretches: StretchView[];
}

export interface VisitElapsedView {
  /** Absent for the time before the first stage, which is the first entry when there is any. */
  stage?: string;
  visit?: number;
  /** The sum of its attempts. */
  ms: number;
  attempts: AttemptElapsedView[];
}

export interface TaskElapsedResponse {
  /** The clock the answer was made with. */
  now: string;
  /** The time of the task's first event. */
  startedAt?: string;
  /** The sum of its visits: from its first event to its end, or to `now` while it goes on. */
  ms: number;
  /** The task's time goes on: its last stretch has no end. */
  running: boolean;
  /** In the order the task made them. */
  visits: VisitElapsedView[];
}
