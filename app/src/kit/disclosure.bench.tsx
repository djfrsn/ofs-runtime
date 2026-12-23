import { type BenchState, touched } from "../workbench/bench.tsx";
import { Disclosure } from "./disclosure.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

export const DISCLOSURE_STATES: readonly BenchState[] = [
  ...touched("row", () => (
    <Disclosure title="1 factory can't be shown" beside="docs-site">
      Its state was written by a newer version.
    </Disclosure>
  )),
  {
    name: "long text",
    draw: () => (
      <Disclosure title="2 factories can't be shown" beside={UNBROKEN}>
        {LONG}
      </Disclosure>
    ),
  },
];
