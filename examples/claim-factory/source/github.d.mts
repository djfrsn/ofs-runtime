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
  request: string;
  criteria?: string[];
}

/** A comment of an issue: the fields a claim reads. */
export interface Comment {
  id: number;
  body: string | null;
  created_at: string;
  author_association: string;
  login: string;
}

/** A claim among an issue's comments. */
export interface Claim {
  id: number;
  claimant: string;
  login: string;
  since: string;
}

/** The calls a claim makes against the repository. */
export interface ClaimApi {
  comments(number: number): Promise<Comment[]>;
  comment(number: number, body: string): Promise<void>;
  remove(id: number): Promise<void>;
  assign(number: number): Promise<void>;
}

export type ClaimAnswer =
  | { claimed: true }
  | { claimed: false; by: string; since: string };

export function config(): { repository: string; label: string };
export function gh(args: string[]): string;
export function itemsOf(issues: Issue[], label: string): Item[];
export function issueOf(ticket: string | undefined): number | undefined;
export function claimBody(claimant: string, branch: string): string;
export function claimsIn(comments: Comment[]): Claim[];
export function claim(
  api: ClaimApi,
  ask: { number: number; claimant: string; branch: string },
): Promise<ClaimAnswer>;
export function githubApi(repository: string): ClaimApi;
