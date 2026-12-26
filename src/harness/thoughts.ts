/**
 * What the agent thinks in a turn, put together from the pieces it sends: each thought for the
 * record once it is whole, and the newest of them for a reader of the running turn
 * (docs/harness.md, "While a turn runs").
 */
import type { ConversationEntry, LiveThought } from "../model/conversation.js";
import { wholeWords } from "./live-tail.js";

/** How much of the thoughts of a running turn is held for its reader, in characters. */
const HELD = 64_000;

/** Where and of whom an update is. */
export interface Moment {
  at: string;
  /** The id of the call that started the helper agent it is of. */
  parent?: string | undefined;
}

/** What an entry of the record says of its moment. */
export type Said = Pick<ConversationEntry, "at" | "of">;

type Thinking = Extract<ConversationEntry, { type: "thinking" }>;

interface ThoughtsOptions {
  /** Takes the turn's secrets out of a text (`hider`). */
  hide: (text: string) => string;
  /** The agent sends a summary of its thinking (`AdapterConfig.thinking`). */
  summary: boolean;
  said: (moment: Moment) => Said;
  /** How many calls the turn has so far. */
  calls: () => number;
  /** Puts a thought that is whole in the record. */
  keep: (thought: Omit<Thinking, "type" | "text">, text: string) => void;
}

export class TurnThoughts {
  private readonly options: ThoughtsOptions;
  private now:
    | { text: string; moment: Moment; message: string | undefined }
    | undefined;
  /** The newest of those that ended. */
  private ended: LiveThought[] = [];
  /** Since when the agent has had no call under way and has written no words; undefined while it has. */
  private idleSince: string | undefined;

  constructor(options: ThoughtsOptions) {
    this.options = options;
  }

  /**
   * The turn began, and nothing came from the agent yet. Whether a reader of the turn sees a
   * difference: an agent that is known to send its thinking is taken to think from here on.
   */
  begins(at: string): boolean {
    if (this.options.summary) this.idles(at);
    return this.waits() !== undefined;
  }

  /** `message` is the agent's id of the thought the text is a piece of, when it says one. */
  add(text: string, moment: Moment, message: string | undefined): void {
    if (this.now !== undefined && this.now.moment.parent !== moment.parent)
      this.end(moment.at);
    if (this.now === undefined) {
      const since = moment.parent === undefined ? this.idleSince : undefined;
      this.now = {
        text,
        moment: { ...moment, at: since ?? moment.at },
        message,
      };
    } else {
      // Codex sends a heading for each of its thoughts, and nothing between them.
      if (this.now.message !== message) this.now.text += "\n\n";
      this.now.text += text;
      this.now.message = message;
    }
  }

  /** `at` is absent at the end of the turn. Whether there was one. */
  end(at?: string): boolean {
    const { now } = this;
    this.now = undefined;
    if (now === undefined) return false;
    if (now.text.trim() === "") return true;
    const text = this.options.hide(now.text);
    const thought = {
      ...this.options.said(now.moment),
      ...(at !== undefined && { endedAt: at }),
      ...this.summary(),
    };
    this.options.keep(thought, text);
    this.hold({ after: this.options.calls(), ...thought, text });
    return true;
  }

  /** The agent writes words that are no thought. Whether a reader of the turn sees a difference. */
  speaks(at: string): boolean {
    const waited = this.waits() !== undefined;
    this.idleSince = undefined;
    return this.end(at) || waited;
  }

  /** A call is under way. */
  works(): void {
    this.idleSince = undefined;
  }

  /** The last thing that was under way ended. */
  idles(at: string): void {
    this.idleSince = at;
  }

  /** Those that ended, and the one under way without its last word, which may be half of a secret. */
  newest(): readonly LiveThought[] {
    const since = this.waits();
    const { now } = this;
    if (now === undefined && since === undefined) return this.ended;
    const text = wholeWords(now?.text ?? "", this.options.hide);
    return [
      ...this.ended,
      {
        after: this.options.calls(),
        ...(now === undefined
          ? { at: since ?? "" }
          : this.options.said(now.moment)),
        text: text.slice(-HELD),
        ...this.summary(),
      },
    ];
  }

  private summary(): { summary?: true } {
    return this.options.summary ? { summary: true } : {};
  }

  /** The oldest go when all of them are more than is held. */
  private hold(thought: LiveThought): void {
    const held = [
      ...this.ended,
      { ...thought, text: thought.text.slice(-HELD) },
    ];
    let size = held.reduce((sum, { text }) => sum + text.length, 0);
    while (size > HELD) size -= held.shift()?.text.length ?? size;
    this.ended = held;
  }

  /**
   * Since when the agent is taken to think although it sent no words of it yet: it thought before
   * in this turn, or is known to send its thinking, and since the turn began or its last call ended
   * nothing came from it. Agents say nothing before the first words.
   */
  private waits(): string | undefined {
    const thinks = this.options.summary || this.ended.length > 0;
    return this.now === undefined && thinks ? this.idleSince : undefined;
  }
}
