// @module-tag ordinary
/**
 * The fields of a payload: one of the wrong kind reads as absent, and one that is absent costs no
 * memory. An index of the control room reads millions of absent fields in a long log
 * (`long-log-memory` in `guarantees.yaml`).
 */
import { expect, it } from "vitest";
import {
  finiteOf,
  flagOf,
  mappingOf,
  numberOf,
  textOf,
} from "../../src/numbers/payload.js";

const READERS = { finiteOf, flagOf, mappingOf, numberOf, textOf };
const READS = 5000;

it.each(Object.entries(READERS))(
  "%s reads an absent field, and one of another kind, as absent",
  (_name, read) => {
    expect(read(undefined)).toBeUndefined();
    expect(read(null)).toBeUndefined();
    expect(read([])).toBeUndefined();
  },
);

it.each(Object.entries(READERS))(
  "%s makes nothing for an absent field",
  (_name, read) => {
    const made = () => {
      const before = process.memoryUsage().heapUsed;
      for (let n = 0; n < READS; n += 1) read(undefined);
      return process.memoryUsage().heapUsed - before;
    };
    made();
    // A failed parse makes some hundred bytes at each read. The middle one of nine rounds: what the
    // engine makes for itself, or a collection, falls into one or two of them.
    const rounds = Array.from({ length: 9 }, made).toSorted((a, b) => a - b);
    expect((rounds[4] ?? Infinity) / READS).toBeLessThan(100);
  },
);
