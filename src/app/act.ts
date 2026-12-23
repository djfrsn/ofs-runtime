/**
 * What the control room's page and its server say to each other about acting: who the page acts
 * as, what it may do at one gate, and the body of an answer. One schema for both sides, so the page
 * cannot send what the server does not read; this module imports zod alone (`app/` builds it into
 * the page).
 */
import { z } from "zod";

/** Where the page asks who it acts as. */
export const SESSION_PATH = "/api/session";
/** Where the page asks what its session may do at one gate: this, a slash and the gate's id. */
export const GATE_RIGHTS_PATH = "/api/session/gate";
/** Where an answer to a gate is sent. */
export const ANSWER_PATH = "/api/act/answer";
/** The header that carries the session's token with every act. */
export const ACT_TOKEN_HEADER = "x-ofs-act-token";
/** The most bytes the body of an act may have. */
export const ACT_BODY_LIMIT = 256 * 1024;

const line = (max: number) => z.string().trim().min(1).max(max);

/** Who the control room acts as, or why it cannot act. */
export const Acts = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person"), name: z.string() }),
  z.object({ kind: z.literal("delegate"), name: z.string() }),
  z.object({ kind: z.literal("none"), reason: z.string() }),
]);
export type Acts = z.infer<typeof Acts>;

/** The answer of `SESSION_PATH`. The token is there when the session can act, and only then. */
export const Session = z.object({ acts: Acts, token: z.string().optional() });
export type Session = z.infer<typeof Session>;

/**
 * What the session may do at one gate. `choices` are the answers it may give, of those the gate
 * declares; null for a gate that takes any words. When it may not, `reason` says why.
 */
export const GateRights = z.discriminatedUnion("may", [
  z.object({ may: z.literal(true), choices: z.array(z.string()).nullable() }),
  z.object({ may: z.literal(false), reason: z.string() }),
]);
export type GateRights = z.infer<typeof GateRights>;

/**
 * An answer to a gate, as `ofs answer` takes one: the choice, the text, and what an answer that
 * sends the task back to work may say of its criteria. `criteria` is the whole list (`--criteria`,
 * as texts and never as a file); the three others are single changes (`--remove-criterion`,
 * `--change-criterion`, `--add-criterion`) and do not go with it.
 */
export const AnswerBody = z
  .strictObject({
    gate: line(64),
    choice: line(200).optional(),
    text: z.string().max(100_000).optional(),
    criteria: z.array(z.string().max(8000)).min(1).max(200).optional(),
    removeCriteria: z.array(line(64)).max(200).optional(),
    changeCriteria: z
      .array(z.strictObject({ id: line(64), text: z.string().max(8000) }))
      .max(200)
      .optional(),
    addCriteria: z.array(z.string().max(8000)).max(200).optional(),
  })
  .refine(
    (body) =>
      body.criteria === undefined ||
      (body.removeCriteria ?? []).length +
        (body.changeCriteria ?? []).length +
        (body.addCriteria ?? []).length ===
        0,
    "criteria gives the whole list: it does not go with removeCriteria, changeCriteria or addCriteria",
  );
export type AnswerBody = z.infer<typeof AnswerBody>;

/** What the server says of an answer it recorded. */
export const Answered = z.object({
  gate: z.object({ id: z.string(), taskId: z.string() }),
  /** Whether a runner is alive to take the task on; without one it waits for `ofs start`. */
  runnerAlive: z.boolean(),
});
export type Answered = z.infer<typeof Answered>;

/** What the server says of an act it refused: the reason, and the command that does the same. */
export const Refused = z.object({
  error: z.string(),
  command: z.string().optional(),
});
export type Refused = z.infer<typeof Refused>;
