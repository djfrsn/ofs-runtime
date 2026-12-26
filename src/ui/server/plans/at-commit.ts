/** What was read at a commit, kept until another commit is asked for. */
export class AtCommit<T> {
  private last: { commit: string; value: Promise<T> } | undefined;

  /** `isWhole`: whether what was read may be kept. */
  get(
    commit: string,
    read: () => Promise<T>,
    isWhole: (value: T) => boolean = () => true,
  ): Promise<T> {
    if (this.last?.commit === commit) return this.last.value;
    const last = { commit, value: read() };
    this.last = last;
    const forget = () => {
      if (this.last === last) this.last = undefined;
    };
    // One that failed, or is not whole, is read again when it is asked for next.
    last.value.then((value) => {
      if (!isWhole(value)) forget();
    }, forget);
    return last.value;
  }
}
