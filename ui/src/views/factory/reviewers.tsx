/**
 * Who reviews: the candidates the review policy picks from, in the order it ranks them on this
 * machine. The reviewer is chosen for each task (by independence from the author's model), so the
 * first candidate is never shown as *the* reviewer (decision 191).
 */
import type {
  MapReviewerCandidateView,
  MapReviewerPlanView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { runsOn } from "./words.ts";

function Candidates(props: {
  readonly list: readonly MapReviewerCandidateView[];
}) {
  return (
    <ol data-slot="reviewer-candidates" className="m-0 mt-3xs pl-lg">
      {props.list.map((c) => (
        <li key={runsOn(c)} className="my-3xs">
          <span className="font-mono">{runsOn(c)}</span>
          <span className="text-sm text-muted"> family {c.family}</span>
        </li>
      ))}
    </ol>
  );
}

const QUIET = "m-0 my-2xs text-sm text-muted";

export function ReviewerPlan(props: { readonly plan: MapReviewerPlanView }) {
  const { plan } = props;
  return (
    <div data-slot="reviewer-plan" className="mt-2xs">
      <p className="m-0 my-2xs text-sm">
        The reviewer is chosen for each task by the review policy
        {plan.role === undefined ? null : (
          <span className="text-muted"> (role {plan.role})</span>
        )}
        : the most independent of the author’s model — another model family
        first, then another model of the same family, then the same model in a
        new session. Ties go to the first listed.
      </p>
      <p className={QUIET}>
        {`Candidates on this machine, in that order (${plural(plan.candidates.length, "candidate")}):`}
      </p>
      <Candidates list={plan.candidates} />
      {plan.unmapped === true ? (
        <p className={QUIET}>
          This machine maps no role for this worker, so its own model is the
          only candidate.
        </p>
      ) : null}
      {plan.escalation === undefined ? null : (
        <>
          <p className={QUIET}>
            At high risk the escalation models review instead:
          </p>
          <Candidates list={plan.escalation} />
        </>
      )}
      {plan.escalationMissing === true ? (
        <p className={QUIET}>
          At high risk an escalation model would review, but no candidate names
          one on this machine: the models above review.
        </p>
      ) : null}
    </div>
  );
}
