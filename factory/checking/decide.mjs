// Whether a week of checking changes became dear enough to start a task that makes it cheaper, and
// what the last such task was worth (docs/quality.md, "What checking costs"). Every function here is
// pure.
import { MEASURES, number, WEEK } from "./measure.mjs";

/** A task that saved less, in percent, is the last one the loop starts by itself. */
export const WORTH = 10;
const ALL = Object.keys(MEASURES);
/** What a person can do about a week that is over and will never have enough runs. */
const STAYS = "That will not change: a later day after `--since` in the loop's file has the loop go on.";

/** How much of a measure a week saves against the one before, in percent; negative when it grew. */
const savedOf = (measure, { before, after }) => {
  const [was, is] = [before, after].map((week) => MEASURES[measure].of(week));
  return was === 0 ? 0 : (1 - is / was) * 100;
};

const change = (measure, weeks) => {
  const [was, is] = [weeks.before, weeks.after].map((week) => number(MEASURES[measure].of(week)));
  const saved = savedOf(measure, weeks);
  const how = `${Math.abs(saved).toFixed(0)}% ${saved < 0 ? "more" : "saved"}`;
  return `${MEASURES[measure].name}: ${was} before, ${is} since (${how}).`;
};

/** What the last task cost and saved, in sentences, and whether it was worth it. */
function worthOf(last, now) {
  const what = `The last task, ${last.id}, cost ${last.cost}`;
  if (last.landed === undefined)
    return {
      text: `${what} and ended as ${last.status}. Its record names no commit on main, so it counts as having saved nothing.`,
      worth: false,
    };
  const { before, after } = last;
  const when = `${what} and landed on ${new Date(last.landed).toISOString().slice(0, 10)}.`;
  if (!before.enough || !after.enough)
    return { text: `${when} There are too few runs in the week before it or since to say what it saved.` };
  const measured = now - last.landed < WEEK ? " So far, less than a week." : "";
  const text = [when, ...ALL.map((measure) => change(measure, last)), measured.trim()];
  const best = Math.max(...last.measures.map((measure) => savedOf(measure, last)));
  return { text: text.filter(Boolean).join(" "), worth: best >= WORTH };
}

/**
 * What the loop does, and why. `week` is this one; `base` the one of the last improvement, which
 * was made at `improved`; `open` a task about this that has not ended; `last` the newest that has,
 * with the measures it was started for and the weeks before and after it landed.
 */
export function decide({ now, over, week, base, improved, open, last }) {
  const worth = last === undefined ? undefined : worthOf(last, now);
  const says = (why, measures) => ({
    text: [worth?.text, why].filter(Boolean).join("\n\n"),
    measures,
  });
  const nothing = (why) => says(`Nothing starts: ${why}`);
  if (open !== undefined) return nothing(`${open} is still open, and one at a time is enough.`);
  if (!week.enough) return nothing("this week has too few runs or landed changes to compare.");
  if (worth?.worth === false)
    return nothing(
      `the last task saved under ${WORTH}%, so whether the next one is worth its price is for a person to say.`,
    );
  if (worth !== undefined && worth.worth === undefined)
    return nothing(
      last.before.enough && now - last.landed < WEEK
        ? "what the last task saved cannot be said yet."
        : `what the last task saved cannot be said. ${STAYS}`,
    );
  if (now - improved < WEEK) return nothing("the last improvement is less than a week old.");
  if (!base.enough)
    return nothing(
      `the week of the last improvement has too few runs or landed changes to compare with. ${STAYS}`,
    );
  const dearer = ALL.filter(
    (measure) => MEASURES[measure].of(week) * 100 >= MEASURES[measure].of(base) * (100 + over),
  );
  const told = ALL.map((measure) => {
    const [then, is] = [base, week].map((one) => MEASURES[measure].of(one));
    const percent = ((is / then - 1) * 100).toFixed(1).replace(/^(?=\d)/, "+");
    return `${MEASURES[measure].name}: ${number(is)}, ${number(then)} in the week of the last improvement (${percent}%).`;
  }).join(" ");
  if (dearer.length === 0) return nothing(`neither number is ${over}% or more over the week of the last improvement. ${told}`);
  return says(`A task starts: ${over}% or more over the week of the last improvement. ${told}`, dearer);
}
