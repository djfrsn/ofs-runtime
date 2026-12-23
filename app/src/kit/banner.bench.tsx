import {
  type BenchState,
  touched,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Banner } from "./banner.tsx";
import { LONG, TASKS } from "./samples.ts";

const BANNER_STATES: readonly BenchState[] = [
  ...touched("fix", () => (
    <Banner
      tone="fix"
      text="Can't run on this machine yet"
      detail="2 things to fix"
      to={TASKS}
    />
  )),
  ...touched("fail", () => (
    <Banner
      tone="fail"
      text="Files don't validate"
      detail="2 errors"
      to={TASKS}
      link="View errors"
    />
  )),
  {
    name: "long text",
    draw: () => <Banner tone="fix" text={LONG} detail={LONG} to={TASKS} />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "banner", title: "Banner", order: 330, states: BANNER_STATES },
];
