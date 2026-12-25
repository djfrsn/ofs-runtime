/** The answer of `GET /api/task/<id>/editor`: which files of a task a person may open in their editor. */

export interface EditorFileView {
  /** The name as the task's record has it: a finding of a review, a place that shows a criterion, or a changed file. */
  file: string;
  /** Why it cannot be opened, as the page says it. Absent of a file that can. */
  why?: string;
  /**
   * The file in the changes of the task's pull request on its forge; `R<line>` after it is a line.
   * Only of a file that cannot be opened and that the forge has.
   */
  forge?: string;
}

export interface TaskEditorResponse {
  files: EditorFileView[];
}
