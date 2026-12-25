/** An issue as the forge's API lists it: the fields the listing reads. */
export interface Issue {
  number: number;
  title: string;
  html_url: string;
  author_association: string;
  user?: { login: string; type: string };
  labels: ({ name: string } | string)[];
  body: string | null;
  pull_request?: { url: string };
}

/** One line of the listing: what a poll trigger's command prints for an item. */
export interface Item {
  key: string;
  ticket: string;
  title: string;
  request: string;
  criteria?: string[];
}

export function splitBody(body: string | null | undefined): {
  text: string;
  criteria: string[];
};

export function itemsOf(issues: Issue[]): Item[];
