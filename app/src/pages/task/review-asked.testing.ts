/** For the tests of what an opened finding says: the question with the review that found something. */
import type { Ask } from "../../data/reads.ts";

/** Of the state `review-loop`: the first review stands as the last that came to a verdict. */
export const firstReviewAsked =
  (ask: Ask): Ask =>
  async (path, ...rest) => {
    const answer = await ask(path, ...rest);
    if (!path.endsWith("/course")) return answer;
    const course = await answer.json();
    for (const { review } of course.visits)
      if (review !== undefined && review.round > 1) delete review.verdict;
    return new Response(JSON.stringify(course));
  };
