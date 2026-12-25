/** Made-up answers where plugins gave signals, or theirs cannot be read. Every name is made up. */
import type {
  ImproveDetailResponse,
  ImproveSignalView,
} from "../../../../src/ui/server/api/improve-detail-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import {
  answerable,
  FACTORY,
  pattern,
  proposal,
  proposalPath,
  report,
  row,
  state,
} from "./seed.ts";
import { detailPath, signal } from "./seed-detail.ts";

const PLUGIN = "example.pull-requests";
const KIND = `${PLUGIN}/pull-request`;
const LABEL = `plugin ${PLUGIN} reports pull-request: abandoned`;

const OF_PLUGIN = row("p-2b2c2d2e-1", {
  pattern: { id: "p-2b2c2d2e", label: LABEL },
  summary: "Ask the planner whether the change is still wanted.",
});

// What a plugin reports has no stage and no worker.
const {
  stage: _stage,
  worker: _worker,
  ...PATTERN
} = pattern("p-2b2c2d2e", LABEL, {
  kind: KIND,
  openProposals: [OF_PLUGIN.id],
});

const LOG = report();
const REPORT = report({
  signals: LOG.signals + PATTERN.signals,
  patterns: [PATTERN, ...LOG.patterns],
  proposals: [OF_PLUGIN, ...LOG.proposals],
});

/** A signal the plugin gave, with its evidence. */
function given(
  eventId: string,
  taskId: string,
  title: string,
  link: NonNullable<ImproveSignalView["link"]>,
): ImproveSignalView {
  const {
    stage: _of,
    worker: _by,
    ...one
  } = signal(eventId, taskId, title, 60, {
    kind: KIND,
    detail: "abandoned",
    excerpt: "The pull request was closed without being merged.",
    link,
  });
  return one;
}

const DETAIL: ImproveDetailResponse = {
  now: minutesAgo(0),
  change: { kind: "gone" },
  signals: [
    given("s-00000000000000a1", "t-k3m9qa", "Show the delivery date", {
      kind: "outside",
      url: "https://example.com/storefront/pull/41",
    }),
    given("s-00000000000000a2", "t-p7wd2c", "Round a refund", {
      kind: "inside",
      path: `/${FACTORY.id}/tasks/t-p7wd2c`,
    }),
    given("s-00000000000000a3", "t-x4hn8s", "Keep the basket", {
      kind: "outside",
      url: "https://example.com/storefront/pull/57",
    }),
  ],
  signalCount: 3,
  hiddenSignals: 0,
  turns: 1,
  compare: [],
};

const LIST = state("Signals that plugins gave", REPORT);

export const PLUGIN_STATES = {
  "plugin-signals": LIST,
  "proposal-of-plugin": {
    ...LIST,
    name: "A proposal made from a plugin's signals",
    at: `improvement/${OF_PLUGIN.id}`,
    answers: new Map<string, object>([
      ...(LIST.answers ?? []),
      [
        proposalPath(OF_PLUGIN.id),
        proposal(OF_PLUGIN, {
          ...answerable(OF_PLUGIN),
          summary:
            "Three pull requests were closed without being merged, each after the change was no longer wanted.",
          events: DETAIL.signals.map(({ eventId, taskId }) => ({
            eventId,
            taskId,
          })),
        }),
      ],
      [detailPath(FACTORY.id, OF_PLUGIN.id), DETAIL],
    ]),
  },
  "plugins-unreadable": state(
    "Signals of plugins that cannot be read",
    report({
      pluginProblem:
        "the signals of plugins cannot be read, so none is counted: file is not a database",
    }),
  ),
} satisfies Record<string, PageState>;
