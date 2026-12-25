/** What the list of scorers and the page of one both draw. */
import { MarkPill } from "../../kit/mark-pill.tsx";
import { unvalidatedWords, validatedWords } from "./figures.ts";
import type { ScorerData } from "./reads.ts";

/** Whether a person's labels agree with the scorer, with the count; why not, as its title. */
export const Validation = ({ scorer }: { readonly scorer: ScorerData }) =>
  scorer.validated ? (
    <MarkPill state="ok" word={validatedWords(scorer)} />
  ) : (
    <MarkPill
      state="warn"
      word={unvalidatedWords(scorer)}
      {...(scorer.reason !== undefined && { detail: scorer.reason })}
    />
  );
