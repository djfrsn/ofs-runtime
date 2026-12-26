/**
 * An old name of an option (docs/removed.md): an alias that is not in the help and says nothing.
 * Apart from `old-spelling.ts`, which the work of a command loads: that needs no commander.
 */
import { Option } from "commander";

/** An option that sets the value of another one, as if that one had been written. */
class OldOption extends Option {
  private readonly now: Option;

  constructor(flags: string, now: string) {
    super(flags, `old spelling of ${now}`);
    this.now = new Option(now);
    this.hideHelp();
  }

  override attributeName(): string {
    return this.now.attributeName();
  }
}

/** The old name of the option `now` (`--note`): it does the same and is not in the help. */
export const oldOption = (flags: string, now: string): Option =>
  new OldOption(flags, now);
