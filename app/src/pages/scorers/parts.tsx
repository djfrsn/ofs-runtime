/** What the list of scorers and the page of one both draw. */
import { StatusPill } from "../../kit/pill.tsx";
import { unvalidatedWords } from "./figures.ts";
import type { ScorerData } from "./reads.ts";

/** Whether a person's labels agree with the scorer; why, as its title. */
export const Validation = ({ scorer }: { readonly scorer: ScorerData }) =>
  scorer.validated ? (
    <StatusPill state="ok" word="Validated" detail={scorer.state} />
  ) : (
    <StatusPill
      state="warn"
      word={unvalidatedWords(scorer)}
      detail={scorer.state}
    />
  );
