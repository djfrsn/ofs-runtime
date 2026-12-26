/** Made-up answers of the server for New task, one for each state. Every name is made up. */
import type { OverviewResponse } from "../../../../src/ui/server/api-types.ts";
import {
  type Refused,
  type Session,
  SESSION_PATH,
  type Started,
} from "../../../../src/app/act.ts";
import { madeUpCard, madeUpOverview } from "../../data/made-up.ts";

const LONG_NAME =
  "storefront-checkout-with-a-name-that-does-not-fit-anywhere-in-the-box";

const withFactory = (card: ReturnType<typeof madeUpCard>): OverviewResponse =>
  madeUpOverview({ factories: [card], registered: 1 });

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  start: { may: true },
  token: "made-up",
};

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

/** What a server that may start a task says of who is there. */
export const MAY_START = new Map<string, object>([[SESSION_PATH, PERSON]]);

/** What one started with `--read-only` says. */
export const MAY_NOT_START = new Map<string, object>([
  [
    SESSION_PATH,
    {
      acts: { kind: "none", reason: READ_ONLY },
      start: { may: false, reason: READ_ONLY },
    } satisfies Session,
  ],
]);

const YAML = `apiVersion: ofs/v0.1
x-ofs:
  request:
    criteria: required
`;

/** One whose factory takes no request without criteria, as its file says. */
export const REQUIRES_CRITERIA = new Map<string, object>([
  ...MAY_START,
  [
    "/api/factory/storefront-00000001/file?name=factory.yaml",
    { name: "factory.yaml", lines: 4, text: YAML },
  ],
]);

/** The task the made-up server says it queued. */
export const STARTED: Started = {
  task: { id: "t-made01", factory: "storefront-00000001" },
  runnerAlive: true,
};

export const START_REFUSED: Refused = {
  error:
    "storefront requires acceptance criteria with every request (x-ofs.request.criteria: required in its factory.yaml): give them with `ofs run --criteria <file>`, or with the `criteria` field of start_task",
  command: "ofs run --detach --factory storefront-00000001 -- 'Made up'",
};

export const ONE_REPOSITORY = withFactory(madeUpCard("storefront", 0));

export const SEVERAL_REPOSITORIES = withFactory(
  madeUpCard("storefront", 0, {
    repositories: [
      "example-org/storefront",
      "example-org/payments",
      "example-org/design-kit",
    ],
  }),
);

export const NO_REPOSITORY = withFactory(
  madeUpCard("storefront", 0, { repositories: [] }),
);

export const LONG_NAMES = withFactory(
  madeUpCard(LONG_NAME, 0, { repositories: [`example-org/${LONG_NAME}`] }),
);
