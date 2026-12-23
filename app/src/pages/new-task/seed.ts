/** Made-up answers of the server for New task, one for each state. Every name is made up. */
import type { OverviewResponse } from "../../../../src/ui/server/api-types.ts";
import { madeUpCard, madeUpOverview } from "../../data/made-up.ts";

const LONG_NAME =
  "storefront-checkout-with-a-name-that-does-not-fit-anywhere-in-the-box";

const withFactory = (card: ReturnType<typeof madeUpCard>): OverviewResponse =>
  madeUpOverview({ factories: [card], registered: 1 });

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
