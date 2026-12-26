/**
 * The task a person names by what it landed: a merged commit, or a pull request's number or
 * address. A tester has one of these and not the task's id. It is looked up in what the logs of
 * the tasks say they landed (`src/exec/landed.ts`); no forge and no repository is asked.
 */
import { taskDelivery } from "../deliver/state.js";
import { TASK_ID_PATTERN } from "../exec/ids.js";
import {
  earlierLandings,
  type EarlierLandings,
  landedOf,
} from "../exec/landed.js";
import type { TaskRecord } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  allStores,
  type Located,
  locateTask,
  LookupError,
  noTaskNamed,
  storeOf,
  type StoreSource,
  taskNamed,
} from "./records.js";

type Found = Located & { task: TaskRecord };

/** What a task's log says it landed: the commits, and the pull requests it delivered. */
type Landing = Omit<EarlierLandings, "round">;

/** `411` or `#411`: a pull request by its number. */
const PULL_NUMBER = /^#?(\d{1,9})$/;
/** A pull request by its address, also of one of its tabs. */
const PULL_ADDRESS = /^(https?:\/\/\S+?\/(?:pull|pulls|merge_requests)\/\d+)/i;
/** A commit, full or abbreviated as git prints it: at least 7 characters. */
const COMMIT = /^[0-9a-f]{7,64}$/i;

/** A way a landing is named: the words for it, and whether a task's landing is the one meant. */
interface Named {
  text: string;
  is(landing: Landing): boolean;
}

/** What `named` may mean among landed changes: a number may also begin a commit. */
function meanings(named: string): Named[] {
  const out: Named[] = [];
  const address = PULL_ADDRESS.exec(named)?.[1]?.toLowerCase();
  if (address !== undefined)
    out.push({
      text: `pull request ${address}`,
      is: ({ pulls }) => pulls.some(({ url }) => url.toLowerCase() === address),
    });
  const number = PULL_NUMBER.exec(named)?.[1];
  if (number !== undefined)
    out.push({
      text: `pull request #${number}`,
      is: ({ pulls }) => pulls.some((pull) => pull.number === Number(number)),
    });
  if (COMMIT.test(named))
    out.push({
      text: `commit ${named}`,
      is: ({ commits }) =>
        commits.some((commit) => commit.startsWith(named.toLowerCase())),
    });
  return out;
}

const listed = (found: readonly Found[]) =>
  found
    .map(({ task, entry }) => `${task.id} in ${entry.name} (${entry.id})`)
    .join(", ");

/** The one task among `places` that landed what `named` means, or a refusal that says why not. */
function landedBy(
  places: readonly Located[],
  named: string,
  means: readonly Named[],
  where: string,
): Found {
  const tasks = places.flatMap(({ entry, store }) =>
    store.listTasks().flatMap((task) => {
      const landed = landedOf(store, task);
      const pull = taskDelivery(
        store.eventsOf(task.id, ["deliver.pull_request"]),
      );
      const landing: Landing = {
        commits: landed?.commits ?? [],
        pulls: pull === undefined ? [] : [pull],
      };
      const place = { entry, store, task };
      const now = { ...place, landed: landed !== undefined, landing };
      const earlier = earlierLandings(store, task.id);
      return earlier === undefined
        ? [now]
        : [now, { ...place, landed: true, landing: earlier }];
    }),
  );
  for (const { is } of means) {
    const hits = tasks.filter((one) => one.landed && is(one.landing));
    // A pull request that two rounds of one task went on with is still of one task.
    const found = [...new Map(hits.map((one) => [one.task.id, one])).values()];
    const [hit, ...others] = found;
    if (others.length > 0)
      throw new LookupError(
        `${found.length} tasks landed ${JSON.stringify(named)}, so it names none of them: ${listed(found)}. Name the one you mean by its task id`,
      );
    if (hit !== undefined)
      return { entry: hit.entry, store: hit.store, task: hit.task };
  }
  const open = tasks.find((one) => means.some(({ is }) => is(one.landing)));
  const but =
    open === undefined
      ? "Name the task by its task id or its ticket key"
      : `It is of task ${open.task.id}, whose log records no landing; ${howToRecord(open.task.id)}`;
  throw new LookupError(
    `no task of ${where} landed ${means.map(({ text }) => text).join(" or ")}. ${but}`,
  );
}

/** What to do for a change that a person merged and the runtime did not see. */
export const howToRecord = (taskId: string): string =>
  `if a person merged it, record that first: ofs note ${taskId} "<text>" --kind merge`;

/**
 * The task `named` names: by its id or its ticket key, as everywhere, and else by the commit or
 * the pull request it landed. With `within`, only that factory is looked in for anything but a
 * task id: a key and a number are a factory's own.
 */
export function checkedTask(
  source: StoreSource,
  named: string,
  within?: RegisteredFactory,
): Found {
  if (TASK_ID_PATTERN.test(named)) return locateTask(source, named);
  const store = within === undefined ? undefined : storeOf(source, within);
  const places =
    within === undefined
      ? allStores(source)
      : store === undefined
        ? []
        : [{ entry: within, store }];
  const means = meanings(named);
  const isTicket = places.some(
    (place) => place.store.listTasks({ ticket: named }).length > 0,
  );
  const where =
    within === undefined
      ? "a registered factory"
      : `${within.name} (${within.id})`;
  if (means.length > 0 && !isTicket)
    return landedBy(places, named, means, where);
  if (within === undefined) return locateTask(source, named);
  if (store === undefined) throw noTaskNamed(named, where);
  const task = taskNamed(store, named, where);
  return { entry: within, store, task };
}
