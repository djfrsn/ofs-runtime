/** The answer of `GET /api/task/<id>/factory-change` (`factory-change.ts`). */

interface FactoryFileChangeView {
  /** In the factory's folder; the name of a worker that has no file there. */
  path: string;
  kind: "added" | "removed" | "changed";
  /**
   * What it says for the task and what it says now, as the runtime reads them; null where there is
   * no such file. Both are absent for one that is only named.
   */
  before?: string | null;
  after?: string | null;
}

export interface TaskFactoryChangeResponse {
  /** Empty when the task runs on the present files, or when they cannot be compared. */
  files: FactoryFileChangeView[];
}
