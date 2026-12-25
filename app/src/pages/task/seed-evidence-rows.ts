/**
 * Made-up criteria for the rows of a task's Evidence view, as a review answered them: with the
 * places that show each, and as a task of before has them. Every name is made up.
 */
import type { TaskEvidenceResponse } from "../../../../src/ui/server/api/evidence-types.ts";
import type { PageState } from "../bench.ts";
import { withEditor } from "./seed-editor.ts";

type Criteria = TaskEvidenceResponse["criteria"];

export const AC = [
  {
    id: "AC1",
    text: "Given a night with new notes, when the job has ended, then a search finds each of them.",
  },
  {
    id: "AC2",
    text: "Given the job fails half way, when a person searches, then the index of the day before answers.",
  },
  {
    id: "AC3",
    text: "Given the two indexes are swapped, when the swap ends, then no search was refused.",
  },
] as const;

const NIGHTLY = "test/index/nightly.test.ts";

/** A criterion that is met, with the sentence of the review and the places it named. */
const holds = (
  id: string,
  text: string,
  evidence: string,
  ...places: { file: string; line: number }[]
) => ({ id, text, review: { met: true, evidence, places } });

/** Reviewed with the places that show each, and every one met. */
export const SEVEN = [
  holds(
    "AC1",
    AC[0].text,
    "A test adds two notes, waits for the job and finds both.",
    { file: NIGHTLY, line: 41 },
    { file: "src/index/job.ts", line: 19 },
  ),
  holds(
    "AC2",
    AC[1].text,
    "The job is stopped half way, and the search still finds the notes of the day before.",
    { file: NIGHTLY, line: 66 },
    { file: "src/index/swap.ts", line: 88 },
  ),
  holds(
    "AC3",
    AC[2].text,
    "A search is asked every 5 ms while the swap goes on, and each is answered.",
    { file: NIGHTLY, line: 88 },
    { file: "src/index/swap.ts", line: 102 },
  ),
  holds(
    "AC4",
    "The page says which day the index is of.",
    "The day stands under the box, and a test reads it.",
    { file: "test/search/page.test.tsx", line: 12 },
  ),
  holds(
    "AC5",
    "Given a note that was deleted in the night, when a person searches the next morning, then it is not found and its place in the list is not left empty.",
    "The list has one note less, and no gap.",
    { file: NIGHTLY, line: 103 },
  ),
  holds(
    "AC6",
    "`ofs index --check` writes nothing.",
    "The folder of the index has the same files after it.",
    { file: "test/index/dry.test.ts", line: 9 },
  ),
  holds(
    "AC7",
    "Given 10,000 notes, when the job begins, then it ends within a minute.",
    "It ends in 48 seconds.",
    { file: "bench/index.bench.ts", line: 12 },
  ),
];

/** Of the seven one fails and one has nothing that shows it, neither of them the first. */
export const FIVE: Criteria = SEVEN.map((one) => {
  if (one.id === "AC7")
    return {
      ...one,
      review: {
        met: false,
        shown: false,
        evidence: "Nothing measures it: no test has a long night.",
      },
    };
  if (one.id !== "AC2") return one;
  return {
    ...one,
    review: {
      met: false,
      evidence:
        "The swap comes before the last batch, so a half-built index can answer.",
      places: [{ file: "src/index/swap.ts", line: 88 }],
    },
  };
});

/** A task of before: its criteria were saved as one, and its review named no places. */
export const ONE: Criteria = [
  {
    id: "AC1",
    text: AC.map(({ text }) => `- ${text}`).join("\n"),
    review: {
      met: true,
      evidence: `(1) Two notes are found: ${NIGHTLY}:41. (2) After a stop half way: :66. (3) While it swaps: :88.`,
    },
  },
];

/** Where the places of the seven are, as the server says it; one file is gone. */
export const withPlaces = (one: PageState, id: string) => {
  const files = SEVEN.flatMap(({ review }) => review.places);
  return withEditor(
    one,
    id,
    files.map((place) =>
      place.file.startsWith("bench/")
        ? {
            file: place.file,
            why: "The task's workspace has no such file now.",
          }
        : place,
    ),
  );
};
