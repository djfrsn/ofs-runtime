/** Renders the Improve view at an address, over a fake server and feed. */
import { render } from "@testing-library/react";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices } from "../../testing/fakes.ts";
import { ImproveView } from "./improve-view.tsx";

export const DOCS = "/api/improve?factory=f-2";
export const OPEN = "/api/improve/proposal/p-limit-2?factory=f-2";
export const REFUSED = "/api/improve/proposal/p-limit-1?factory=f-2";

export function show(
  hash: string,
  entries: ReadonlyArray<readonly [string, FakeAnswer]>,
) {
  history.replaceState(null, "", hash);
  const answers = new Map(entries);
  const fake = fakeServices(answers);
  const view = render(
    <ServicesProvider services={fake.services}>
      <ImproveView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  return { ...fake, answers, view };
}
