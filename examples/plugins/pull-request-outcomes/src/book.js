// The records of one run: what the host has, with what the run changed of it. Only what changed is
// answered, so a run that learned nothing new answers with nothing.
import { isDeepStrictEqual } from "node:util";
import { nameOf, readAll, replaced } from "./deliveries.js";

/** The most records the host takes in one answer. */
const RECORDS = 500;

/** The answer is full: what is left to do is done in the next run. */
export class NoRoom extends Error {}

export class Book {
  #records;
  /** What the host has of the tasks that were asked for, by task. */
  #stored = new Map();
  /** What this run changed, by task and then by the record's name. */
  #changed = new Map();
  #count = 0;

  constructor(records) {
    this.#records = records;
  }

  #changedOf(task) {
    return [...(this.#changed.get(task)?.values() ?? [])];
  }

  /** The records of a task as they will be once this run is stored. */
  async of(task) {
    if (!this.#stored.has(task))
      this.#stored.set(task, await readAll(this.#records, { task }));
    return replaced(this.#stored.get(task), this.#changedOf(task));
  }

  /** Throws `NoRoom` when so many records may not fit any more. */
  need(records) {
    if (this.#count + records > RECORDS) throw new NoRoom("the answer is full");
  }

  /** Takes all of the records, which belong together, or throws `NoRoom` and takes none. */
  putAll(records) {
    const fresh = records.filter((record) => {
      const known = [
        ...this.#changedOf(record.task),
        ...(this.#stored.get(record.task) ?? []),
      ].find((one) => nameOf(one) === nameOf(record));
      return !isDeepStrictEqual(known, record);
    });
    const more = fresh.filter(
      (record) => !this.#changed.get(record.task)?.has(nameOf(record)),
    ).length;
    this.need(more);
    this.#count += more;
    for (const record of fresh) {
      const { task } = record;
      if (!this.#changed.has(task)) this.#changed.set(task, new Map());
      this.#changed.get(task).set(nameOf(record), record);
    }
  }

  put(record) {
    this.putAll([record]);
  }

  changed() {
    return [...this.#changed.keys()].flatMap((task) => this.#changedOf(task));
  }
}
