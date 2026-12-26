/** What `GET /api/factory/<id>/branches` says. */
export interface BranchesResponse {
  /** The branches every repository of the factory has, by name. */
  branches: string[];
  /** A remote did not answer, so these are the ones a checkout last fetched: others may be there. */
  unasked?: true;
}
