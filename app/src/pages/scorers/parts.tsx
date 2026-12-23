/** What the list of scorers and the page of one both draw. */
import { Badge, StatusPill } from "../../kit/pill.tsx";
import type { ScorerData } from "./reads.ts";

/** Whether a person's labels agree with the scorer; why, as its title. */
export const Validation = ({ scorer }: { readonly scorer: ScorerData }) =>
  scorer.validated ? (
    <StatusPill state="ok" word="Validated" detail={scorer.state} />
  ) : (
    <Badge text="Not validated" />
  );
