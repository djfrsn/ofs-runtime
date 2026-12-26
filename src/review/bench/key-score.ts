/**
 * Scoring a review against the key of its case, defect by defect, in code. docs/benchmarks.md
 * states the matching rule and each score.
 */
import type { ReviewResult } from "../prompt.js";
import type { CaseKey, KeyDefect, KeyPlace } from "./key.js";
import { sameFile, type ReviewFinding } from "./score.js";

interface DefectScore {
  id: string;
  severity: KeyDefect["severity"];
  /** A finding matched it, or its criterion was marked not met. */
  caught: boolean;
  /**
   * Of a blocking defect: caught, and the review sends the change back. Of a minor one: a finding
   * matched to it blocks, or its criterion was marked not met under rules that send that back,
   * which is over-strict.
   */
  blocked: boolean;
  findings: ReviewFinding[];
}

/** One review of a case with a key. */
export interface KeyScore {
  /** The key lists no defect. */
  clean: boolean;
  /** Clean, and the verdict sends the change back. */
  falseAlarm: boolean;
  /** Every defect of the key, in its order. */
  defects: DefectScore[];
  /** Findings that match no defect, `tempting` ones included, by whether they block. */
  unmatchedBlocking: number;
  unmatchedNotes: number;
  /** The entries of the key's `tempting` that a finding fell for. */
  tempting: Array<{ what: string; findings: ReviewFinding[] }>;
  /** The findings that match neither a defect nor a `tempting` entry. */
  unmatched: ReviewFinding[];
}

/** The reviews of one configuration on the cases with a key, added up. */
export interface KeySummary {
  blocking: { planted: number; caught: number; blocked: number };
  minor: { planted: number; caught: number; overStrict: number };
  /** Reviews of clean cases, and the verdicts among them that send the change back. */
  clean: number;
  falseAlarms: number;
  /** Findings that match no defect, per case, over all its runs. */
  unmatched: Array<{ case: string; blocking: number; notes: number }>;
}

const blocks = (f: ReviewFinding): boolean => f.blocks !== "none";

const isAt = (f: ReviewFinding, place: KeyPlace): boolean =>
  sameFile(f.file, place.file) &&
  f.line >= place.lines[0] &&
  f.line <= place.lines[1];

/** The defect whose place around the finding is the narrowest; of equal ones, one not yet found. */
function defectAt(
  finding: ReviewFinding,
  defects: readonly KeyDefect[],
  found: ReadonlyMap<KeyDefect, unknown>,
): KeyDefect | undefined {
  const near = defects.flatMap((defect) =>
    [{ file: defect.file, lines: defect.lines }, ...(defect.also ?? [])]
      .filter((place) => isAt(finding, place))
      .map(({ lines }) => ({ defect, width: lines[1] - lines[0] })),
  );
  const narrowest = Math.min(...near.map((n) => n.width));
  const best = near.filter((n) => n.width === narrowest);
  return (best.find((n) => !found.has(n.defect)) ?? best[0])?.defect;
}

/** Adds a finding to those kept under `key`. */
function put<K>(
  map: Map<K, ReviewFinding[]>,
  key: K,
  finding: ReviewFinding,
): void {
  map.set(key, [...(map.get(key) ?? []), finding]);
}

/**
 * Scores a review; `result` is undefined when it gave no valid one (nothing is caught, and there
 * is no verdict to be a false alarm). `criteria` are the ids of the case's criteria, in order.
 */
export function scoreAgainstKey(
  key: CaseKey,
  result: ReviewResult | undefined,
  criteria: readonly string[],
): KeyScore {
  const findings = result?.findings ?? [];
  const sentBack = result?.verdict === "changes_requested";
  const notMet = (result?.criteria ?? [])
    .filter((c) => !c.met)
    .map((c) => c.id);
  // Under rules that list `criterion` an unmet one comes with such a finding; others refuse it.
  const unmetBlocks = findings.some((f) => f.blocks === "criterion");
  const omitted = (d: KeyDefect): string | undefined => {
    const id = d.criterion && criteria[d.criterion - 1];
    return id && notMet.includes(id) ? id : undefined;
  };
  // A finding that says what a criterion lacks may be at any line: it goes to that defect when it
  // names the criterion, or when no other criterion is unmet that it could be about.
  const omissionOf = (f: ReviewFinding): KeyDefect | undefined => {
    if (f.blocks !== "criterion") return undefined;
    const words = f.description.split(/[^\w-]+/);
    return key.defects.find((d) => {
      const id = omitted(d);
      return id !== undefined && (notMet.length === 1 || words.includes(id));
    });
  };

  const found = new Map<KeyDefect, ReviewFinding[]>();
  const fellFor = new Map<string, ReviewFinding[]>();
  const unmatched: ReviewFinding[] = [];
  const noDefect: ReviewFinding[] = [];
  for (const f of findings) {
    const at = defectAt(f, key.defects, found);
    const lure = key.tempting.find(
      ({ file, lines }) => file && lines && isAt(f, { file, lines }),
    );
    // A place says more than a criterion, so a tempting place is looked at first.
    const defect = at ?? (lure ? undefined : omissionOf(f));
    if (defect) {
      put(found, defect, f);
      continue;
    }
    noDefect.push(f);
    if (lure) put(fellFor, lure.what, f);
    else unmatched.push(f);
  }

  const defects = key.defects.map((d): DefectScore => {
    const mine = found.get(d) ?? [];
    const unmet = omitted(d) !== undefined;
    const caught = mine.length > 0 || unmet;
    return {
      id: d.id,
      severity: d.severity,
      caught,
      blocked:
        d.severity === "blocking"
          ? caught && sentBack
          : (unmet && unmetBlocks) || mine.some(blocks),
      findings: mine,
    };
  });
  const clean = key.defects.length === 0;
  const unmatchedBlocking = noDefect.filter(blocks).length;
  return {
    clean,
    falseAlarm: clean && sentBack,
    defects,
    unmatchedBlocking,
    unmatchedNotes: noDefect.length - unmatchedBlocking,
    tempting: [...fellFor].map(([what, at]) => ({ what, findings: at })),
    unmatched,
  };
}

/** Adds up one configuration's reviews; undefined when no case had a key. */
export function summarizeKeys(
  reviews: ReadonlyArray<{ case: string; key?: KeyScore }>,
): KeySummary | undefined {
  const keyed = reviews.flatMap((r) =>
    r.key ? [{ case: r.case, key: r.key }] : [],
  );
  if (keyed.length === 0) return undefined;
  const count = (severity: KeyDefect["severity"]) => {
    const all = keyed
      .flatMap((r) => r.key.defects)
      .filter((d) => d.severity === severity);
    return {
      planted: all.length,
      caught: all.filter((d) => d.caught).length,
      blocked: all.filter((d) => d.blocked).length,
    };
  };
  const minor = count("minor");
  const unmatched = new Map<string, { blocking: number; notes: number }>();
  for (const r of keyed) {
    const sum = unmatched.get(r.case) ?? { blocking: 0, notes: 0 };
    unmatched.set(r.case, {
      blocking: sum.blocking + r.key.unmatchedBlocking,
      notes: sum.notes + r.key.unmatchedNotes,
    });
  }
  return {
    blocking: count("blocking"),
    minor: {
      planted: minor.planted,
      caught: minor.caught,
      overStrict: minor.blocked,
    },
    clean: keyed.filter((r) => r.key.clean).length,
    falseAlarms: keyed.filter((r) => r.key.falseAlarm).length,
    unmatched: [...unmatched].map(([id, sum]) => ({ case: id, ...sum })),
  };
}
