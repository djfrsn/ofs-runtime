/** The way to the form that plans a run of a suite. */
import { ButtonLink } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
import { placeOf } from "../../shell/places.ts";

/** The part of the address after a suite that plans a run of it; no run has such an id. */
export const NEW = "new";

/** The way from a suite, or from a run of it, to the form that plans a run. */
export const PlanLink = (props: {
  readonly factory: string;
  readonly suite: string;
  readonly text?: "Run" | "Re-run";
}) => (
  <ButtonLink
    look="primary"
    text={props.text ?? "Run"}
    icon={<Icon name="play" />}
    to={{
      kind: "inside",
      path: placeOf(props.factory, "benchmarks", props.suite, NEW),
    }}
  />
);
