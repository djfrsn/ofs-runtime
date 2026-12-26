// Which entries under `releases:` of the plan files are met (docs/releasing.md, "The plan files"). The
// files are read by the one reader there is, src/ui/server/plans/, so a release and the control room's
// page say the same of an entry, as long as the page shows the files and not the queue. The reader is
// used as built: the setup of a task builds it.

const BUILT = new URL("../../dist/ui/server/plans/", import.meta.url);

/** The files of the reader, each with what is used of it. */
const READER = { "read.js": "readPlans", "landed.js": "readLanded", "view.js": "planViews" };

async function built() {
  try {
    const found = Object.entries(READER).map(async ([file, name]) => [
      name,
      (await import(new URL(file, BUILT).href))[name],
    ]);
    return Object.fromEntries(await Promise.all(found));
  } catch (error) {
    throw new Error(
      `the plan files are read with the built runtime; run npm run build, then ofs retry: ${error.message}`,
    );
  }
}

/**
 * A name for each entry of a plan: the plan and what the entry needs, in any order. A second entry of
 * the same plan with the same needs gets `#2`: it is there for the tasks that were added later.
 */
function idsOf({ plan, releases }) {
  const seen = new Map();
  return releases.map(({ needs }) => {
    const id = `${plan}/${needs.toSorted().join("+")}`.replace(/\s+/g, " ");
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return count === 1 ? id : `${id}#${count}`;
  });
}

/**
 * What the plan files at the commit `plans` say of `commit`, a commit of the branch whose tip is `main`:
 *
 * - `met`: `{ id, goal }` of each entry that raises the middle number and is met. One with
 *   `when: merged` asks what is on main, any other what `commit` holds. One that a person gave the
 *   version it became (`released`) is over;
 * - `titles`: the title of each task by its key;
 * - `unread`: the files that are no plan. Their entries count once they can be read.
 */
export async function readEntries(cwd, { plans, main }, commit, reader) {
  if (plans === undefined) return { met: [], titles: new Map(), unread: [] };
  const { readPlans, readLanded, planViews } = reader ?? (await built());
  const files = await readPlans(cwd, plans);
  const viewsAt = async (tip) =>
    planViews(files.plans, {
      landed: await readLanded(cwd, tip),
      here: new Map(),
      on: new Map(),
    });
  const [tested, merged] = await Promise.all([viewsAt(commit), viewsAt(main)]);
  const met = files.plans.flatMap((plan, at) => {
    const ids = idsOf(plan);
    return plan.releases.flatMap(({ when, raises, released }, entry) => {
      const views = when === "merged" ? merged : tested;
      const counts = raises === "middle" && !released && views[at].releases[entry].met;
      return counts ? [{ id: ids[entry], goal: plan.goal }] : [];
    });
  });
  const tasks = files.plans.flatMap(({ groups }) => groups.flatMap((group) => group.tasks));
  return {
    met,
    titles: new Map(tasks.map(({ key, title }) => [key, title])),
    unread: files.unread.map(({ file }) => file),
  };
}
