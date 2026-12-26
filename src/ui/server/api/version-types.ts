/**
 * What `GET /api/inbox` says of a released version that waits for a person (docs/execution.md,
 * "Marking a version done"). Types only, so the page can name them without the server's code.
 */
import type { FactoryRefView } from "../api-types.js";

interface VersionTaskRow {
  id: string;
  ticket?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** The first line of its request. */
  title: string;
  /** One line of what to open or do; absent when the task's record has nothing to go by. */
  try?: string;
}

export interface WaitingVersionView {
  factory: FactoryRefView;
  version: string;
  /** The full id of the commit that was released. */
  commit: string;
  /** When it was released. */
  at: string;
  repository: string;
  /** The last state every one of its tasks has reached; absent when there is none. */
  state?: string;
  /** The tasks nobody has said are done, those of an earlier version among them. */
  tasks: VersionTaskRow[];
}
