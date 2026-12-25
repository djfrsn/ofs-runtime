/** The answer of `GET /api/label-walk`: what a person labels next for one scorer, and how far they are. */
import type { AgreementFacts } from "../../../measure/scorer-facts.js";

/** One label the scorer defines; the person chooses among these. */
interface WalkLabelView {
  value: string;
  description?: string;
}

/** One check of the sample's task, as its log has it. */
export interface WalkCheckView {
  name: string;
  command: string;
  passed: boolean;
}

/**
 * One sample to label. It carries nothing of what the judge said of it: the verdicts are given only
 * in the answer to the last label of the walk (`POST /api/act/label`).
 */
export interface WalkSampleView {
  /** `<task>/<target>`: what a label is sent for. */
  key: string;
  /** What of the task the scorer judged: a worker, a stage, or `task`. */
  target: string;
  /** The first line of the task's request. */
  title: string;
  /** What the judge was shown, as it was built for the judge. */
  evidence: string;
  checks: WalkCheckView[];
}

export interface LabelWalkResponse {
  factory: { id: string; name: string };
  scorer: {
    slug: string;
    name: string;
    description?: string;
    labels: WalkLabelView[];
    /** How many labelled samples the scorer's validation needs, and the agreement it needs. */
    minSamples: number;
    minAgreement: number;
  };
  /** Verdicts of the judge under the current rubric: what there is to label at all. */
  samples: number;
  /** How many of them the person labelled. How the judge graded them is not said. */
  labelled: number;
  /** How many the walk asks for, or fewer when there are fewer verdicts. */
  of: number;
  /** The samples of the walk that have no label yet, in the order they are asked. */
  todo: string[];
  /** Once the walk is over: the samples outside it, any of which may be labelled too. */
  later: string[];
  /** The sample `?key=` names, else the first of `todo`; absent when nothing is left to label. */
  sample?: WalkSampleView;
  /**
   * This and the next two are there only once the walk is over, since what moves with a label says
   * what the judge said.
   */
  validated?: boolean;
  /** Why it is not. */
  reason?: string;
  /** There when a record is on the judge as it is now: counts, and no verdict. */
  agreement?: AgreementFacts;
}
