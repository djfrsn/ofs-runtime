/** The payload of the event of a title no model could write (`src/runtime/title.ts`, docs/events.md). */
export interface TitlePayloadMap {
  /** No answer of the model could be the task's title: the name it has stays, and none is asked for again. */
  "title.failed": {
    /** Why the last answer was not taken, or why there was none. */
    reason: string;
    /** How often the model was asked. */
    attempts: number;
  };
}
