/** An issue as the forge's API lists it: the fields the listing reads. */
export interface Issue {
  number: number;
  title: string;
  html_url: string;
  author_association: string;
  labels: ({ name: string } | string)[];
  body: string | null;
  pull_request?: { url: string };
}

/** One line of the listing. */
export interface Item {
  key: string;
  ticket: string;
  title: string;
  request: string;
  criteria?: string[];
}

/** A comment of an issue: the fields a claim reads. */
export interface Comment {
  id: number;
  body: string | null;
  created_at: string;
  updated_at?: string;
  author_association: string;
  login: string;
}

/** The claim a claim took the issue over from. */
export interface After {
  id: number;
  /** When that claim was last edited, as the taker read it. */
  seen: string;
  by: string;
  expired: string;
}

/** What a claim's marker holds. */
export interface Marker {
  claimant: string;
  lease?: number;
  n?: number;
  after?: After;
  done?: boolean;
}

/** A claim among an issue's comments. */
export interface Claim {
  id: number;
  claimant: string;
  login: string;
  since: string;
  updated: string;
  lease: number;
  n: number;
  after?: After;
  done: boolean;
}

/** The calls a claim makes against the repository. */
export interface ClaimApi {
  comments(number: number): Promise<Comment[]>;
  comment(number: number, body: string): Promise<void>;
  edit(id: number, body: string): Promise<void>;
  remove(id: number): Promise<void>;
  assign(number: number): Promise<void>;
}

export type ClaimAnswer =
  | { claimed: true; after?: { by: string; expired: string } }
  | { claimed: false; by: string; since: string };

/** Who asks, for which issue. */
export interface Ask {
  number: number;
  claimant: string;
  branch: string;
}

export function config(): { repository: string; label: string };
export function gh(args: string[]): string;
export function itemsOf(issues: Issue[], label: string): Item[];
export function issueOf(ticket: string | undefined): number | undefined;
export function claimBody(line: string, marker: Marker): string;
export function claimsIn(comments: Comment[]): Claim[];
export function claim(
  api: ClaimApi,
  ask: Ask & { leaseSeconds?: number; now?: number },
): Promise<ClaimAnswer>;
export function end(
  api: ClaimApi,
  ask: Ask & { status: string; reason: string; pullRequest: string },
): Promise<void>;
export function githubApi(repository: string): ClaimApi;
