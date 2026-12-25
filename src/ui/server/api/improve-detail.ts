/**
 * What a proposal's record and its repository hold beyond the proposal itself
 * (`GET /api/improve/proposal/<id>/detail`, mounted by `improve.ts`): the change as files, hunks and
 * lines, the signals it was made from, how many turns its session took, and the reports of a
 * comparison on the benchmark when a person has run one.
 *
 * The change is read as `ofs improve diff` reads it (`src/improve/diff.ts`): the patch file, or
 * `git diff` between the two commits the record names, with no external diff program. Nothing is
 * written. A record is read as it is found, each field on its own. Text of the log is sent with
 * the folders of this machine replaced, as the keys of a pattern are (docs/improve.md, "Keys").
 */
import { statSync } from "node:fs";
import { z } from "zod";
import { addressOf, type Place } from "../../../app/place.js";
import { compareFiles } from "../../../improve/bench-commands.js";
import { parseDiff, proposalDiff } from "../../../improve/diff.js";
import { proposalFolder } from "../../../improve/read.js";
import type { ProposalView } from "../../../improve/records.js";
import { scrubPaths } from "../../../model/commands.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { TaskCalledView } from "../api-types.js";
import { storedLabels } from "../../../runtime/records.js";
import { titleOf, type UiContext } from "../context.js";
import { lenientList, lenientObject, optionalText } from "../lenient.js";
import type {
  ImproveChangeView,
  ImproveCompareView,
  ImproveDetailResponse,
  ImproveSignalView,
} from "./improve-detail-types.js";

/** The most signals of one proposal that are sent; a roll-up can hold hundreds. */
const MAX_SIGNALS = 100;
/** The most lines of a change that are sent. */
const MAX_LINES = 2000;

const orEmpty = z.string().catch("");

/** The parts of a record this route reads that `proposal-record.ts` does not. */
const Detail = lenientObject(
  z.object({
    state: orEmpty,
    pattern: lenientObject(
      z.object({
        signals: lenientList(
          lenientObject(
            z.object({
              eventId: orEmpty,
              taskId: orEmpty,
              kind: orEmpty,
              time: orEmpty,
              stage: optionalText,
              worker: optionalText,
              detail: optionalText,
              excerpt: optionalText,
              target: optionalText,
              plugin: optionalText,
            }),
          ),
        ),
      }),
    ),
    turns: lenientList(z.unknown()),
    bench: lenientObject(z.object({ suites: lenientList(optionalText) })),
  }),
);

/** The change, as lines; `none` for a record that kept none, `gone` for one that cannot be read. */
async function changeOf(record: ProposalView): Promise<ImproveChangeView> {
  if (record.current === "refused") return { kind: "none" };
  let text: string;
  try {
    text = await proposalDiff(record, { plain: true });
  } catch {
    // Why it cannot be read names the repository's folder: the page gets the command instead.
    return { kind: "gone" };
  }
  const { files, cut } = parseDiff(text, MAX_LINES);
  return { kind: "lines", files, cut };
}

/** What a task is called; nothing for a task the factory's state no longer has. */
function calledIn(ctx: UiContext, entry: RegisteredFactory) {
  const store = ctx.home.tryStore(entry);
  const known = new Map<string, TaskCalledView | undefined>();
  return (taskId: string): TaskCalledView | undefined => {
    if (taskId === "" || store === undefined) return undefined;
    if (!known.has(taskId)) {
      const request = store.getTask(taskId)?.request;
      known.set(
        taskId,
        request === undefined
          ? undefined
          : { title: titleOf(request), ...storedLabels(store, taskId) },
      );
    }
    return known.get(taskId);
  };
}

/** When a file was written, or nothing when it is not there. */
function writtenAt(file: string): string | undefined {
  try {
    return statSync(file).mtime.toISOString();
  } catch {
    return undefined;
  }
}

function compareOf(folder: string, suites: string[]): ImproveCompareView[] {
  return suites.map((suite) => {
    const view: ImproveCompareView = { suite };
    // A suite's name is a folder's name in the factory; one that could leave the record's folder
    // names no report.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(suite)) return view;
    const files = compareFiles(folder, suite);
    const currentAt = writtenAt(files.current);
    const proposedAt = writtenAt(files.proposed);
    if (currentAt !== undefined) view.currentAt = currentAt;
    if (proposedAt !== undefined) view.proposedAt = proposedAt;
    return view;
  });
}

/**
 * The evidence a plugin gave with a signal. The record keeps its address alone; a plugin's is of the
 * web or a path in the control room. One that is not followed is not sent, as on a task's timeline.
 */
function evidenceLink(target: string): Place | undefined {
  const link: Place = /^https?:\/\//.test(target)
    ? { kind: "outside", url: target }
    : { kind: "inside", path: target };
  return addressOf(link) === undefined ? undefined : link;
}

export async function improveDetail(
  ctx: UiContext,
  entry: RegisteredFactory,
  record: ProposalView,
  /** The same record without the grades that are hidden now. */
  shown: ProposalView,
): Promise<ImproveDetailResponse> {
  const fields = Detail.parse(record);
  const visible = Detail.parse(shown).pattern.signals;
  const called = calledIn(ctx, entry);
  const signals = visible
    .slice(0, MAX_SIGNALS)
    .map((signal): ImproveSignalView => {
      const view: ImproveSignalView = {
        eventId: signal.eventId,
        taskId: signal.taskId,
        kind: signal.kind,
        time: signal.time,
        ...called(signal.taskId),
      };
      if (signal.stage !== undefined) view.stage = signal.stage;
      if (signal.worker !== undefined) view.worker = signal.worker;
      if (signal.detail !== undefined) view.detail = scrubPaths(signal.detail);
      if (signal.excerpt !== undefined)
        view.excerpt = scrubPaths(signal.excerpt);
      // The target of a signal of the log is what was denied, which can name a folder of this
      // machine: only a plugin's is an address.
      if (signal.plugin !== undefined && signal.target !== undefined) {
        const link = evidenceLink(signal.target);
        if (link !== undefined) view.link = link;
      }
      return view;
    });
  return {
    now: ctx.nowIso(),
    change: await changeOf(record),
    signals,
    signalCount: fields.pattern.signals.length,
    hiddenSignals: fields.pattern.signals.length - visible.length,
    turns: fields.turns.length,
    compare: compareOf(
      proposalFolder(entry, ctx.home.env, record.id),
      fields.bench.suites.filter((suite) => suite !== undefined),
    ),
  };
}
