/**
 * Signals: facts in a factory's event log that say something went wrong and a person or a check
 * had to act. Pure functions over events (no store, no file system, no clock), read loosely by
 * type string and payload field, so a log with event types this module does not know is read,
 * not rejected. Definitions: docs/improve.md, "Signals".
 */

/** The fields of an event the signals read. `OfsEvent` fits it. */
export interface SignalEvent {
  id: string;
  seq: number;
  time: string;
  taskId: string;
  type: string;
  stage?: string;
  worker?: string;
  payload?: unknown;
}

export type SignalKind =
  /** `edge.chosen` with `kickback: true`: a person sent the work back. */
  | 'kickback'
  /** `task.retried`: a person retried a failed task. */
  | 'retried'
  /** `task.cancelled`: a person cancelled a task. */
  | 'cancelled'
  /** `check.ran` with `passed: false`. */
  | 'check-failed'
  /** `output.rejected` (not the one that follows a failed check in the same attempt). */
  | 'output-rejected'
  /** `edge.rejected`: the scope worker's edge answer was refused. */
  | 'edge-rejected'
  /** `gate.rejected`: the scope worker's gate decision was refused. */
  | 'gate-rejected'
  /**
   * A stage entered again. Keyed by the transition that sent the work back (an `edge.chosen` to a
   * stage first visited no later than the stage it leaves); the forward re-entries that follow
   * are the same loop and no signal. A `visit.counted` above 1 with no edge before it (a retry
   * resumed there, say) is a signal of its own, keyed by the stage.
   */
  | 'rework'
  /** `visit.limit`: entering again would exceed `maxVisits`. */
  | 'visit-limit'
  /** `permission.decided` with `decision: denied`. */
  | 'permission-denied'
  /** `task.failed`. */
  | 'task-failed'
  /** `error`: the driver or workspace provider threw. */
  | 'error'
  /** `score.recorded` with `passed: false` from a scorer with `x-improve: true`. */
  | 'judge-failed';

export const SIGNAL_KINDS: readonly SignalKind[] = [
  'kickback',
  'retried',
  'cancelled',
  'check-failed',
  'output-rejected',
  'edge-rejected',
  'gate-rejected',
  'rework',
  'visit-limit',
  'permission-denied',
  'task-failed',
  'error',
  'judge-failed',
];

/** Event types the signals read (a reader may fetch only these). */
export const SIGNAL_EVENT_TYPES: readonly string[] = [
  'stage.started',
  'gate.answered',
  'output.accepted',
  'edge.chosen',
  'task.retried',
  'task.cancelled',
  'check.ran',
  'output.rejected',
  'edge.rejected',
  'gate.rejected',
  'visit.counted',
  'visit.limit',
  'permission.decided',
  'task.failed',
  'error',
  'score.recorded',
];

export interface Signal {
  kind: SignalKind;
  taskId: string;
  /** The event the signal is. */
  eventId: string;
  seq: number;
  time: string;
  stage?: string;
  worker?: string;
  /**
   * What the signal is about, normalised for grouping: a check name, a command class, a reason
   * class, a failed step, a scorer slug, the stage a kickback went back to.
   */
  detail?: string;
  /**
   * Text from the log (a gate answer, a note, a reason, a check's output tail), for the person's
   * report and the proposal session's prompt only. It is never written to the repository.
   */
  excerpt?: string;
  /**
   * What a denied tool call or command was aimed at, as the log has it (the tool call's title, or
   * the command line). May hold paths of this machine: it is never part of a pattern's key, id or
   * label; the proposal session sees it.
   */
  target?: string;
  /**
   * Other events behind the signal: the `gate.answered` before a kickback; for a kickback or a
   * loop, the `edge.chosen` and the sending stage's `output.accepted`.
   */
  related?: string[];
  /** A judge's failing score whose scorer is not validated (only with `includeUnvalidated`). */
  unvalidated?: boolean;
}

export interface SignalOptions {
  /** Slugs of the scorers that declare `x-improve: true`. Scores of other scorers are ignored. */
  improveScorers: ReadonlySet<string>;
  /** Count failing scores of scorers that are not validated, labelled `unvalidated`. Default false. */
  includeUnvalidated?: boolean;
  /**
   * The workspace folder of a task (`$OFS_HOME/factories/<id>/workspaces/<task>`), each spelling
   * of it (as written and with symlinks resolved), to say whether a denied tool call was aimed
   * inside it. Without it, a path is inside when it has the segment `/workspaces/<task>/`.
   */
  workspaceOf?: (taskId: string) => readonly string[];
}

const EXCERPT_LIMIT = 500;
/** Characters of the sending stage's accepted output given with a loop or a kickback. */
export const OUTPUT_LIMIT = 1500;

function field(payload: unknown, key: string): unknown {
  return typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>)[key] : undefined;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

function clip(text: string | undefined, limit = EXCERPT_LIMIT): string | undefined {
  if (text === undefined) return undefined;
  const t = text.trim();
  if (t === '') return undefined;
  return t.length > limit ? `${t.slice(0, limit - 1)}…` : t;
}

/** Cuts `text` at `limit` characters with a marker that says how much was left out. */
export function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}… [cut: ${text.length - limit} more characters]` : text;
}

const PATH_TOKEN = /(^|[\s(=:,'"`[])((?:~|[A-Za-z]:)?[/\\][^\s'"`(),;\]]*)/g;

/**
 * Absolute paths (`/…`, `~/…`, `C:\…`) replaced with `<path>`: a pattern's key and label never
 * hold a path of this machine.
 */
export function scrubPaths(text: string): string {
  return text.replace(PATH_TOKEN, (_m, pre: string, path: string) => (path.length > 1 ? `${pre}<path>` : `${pre}${path}`));
}

/**
 * A reason in a form that groups: lower case, the first line only, quoted parts and numbers
 * replaced, at most 80 characters. "check tests failed: `npm test` exited with 1" and the same
 * with exit 2 fall in one group.
 */
export function reasonClass(text: string): string {
  let t = (text.split('\n')[0] ?? '').toLowerCase();
  t = t.replace(/`[^`]*`|"[^"]*"|'[^']*'/g, '…');
  t = scrubPaths(t);
  t = t.replace(/\b[0-9a-f]{7,64}\b/g, '#').replace(/\d+(\.\d+)?/g, '#');
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > 80) {
    const cut = t.slice(0, 80);
    const space = cut.lastIndexOf(' ');
    t = `${space > 40 ? cut.slice(0, space) : cut}…`;
  }
  return t === '' ? '(no reason)' : t;
}

/** Programs whose second word is a subcommand (`git push`, `npm run`, `npx eslint`). */
const SUBCOMMAND_PROGRAMS = new Set(['git', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'deno', 'uv', 'poetry', 'pip', 'pip3', 'cargo', 'go', 'gh', 'docker', 'kubectl', 'helm', 'terraform', 'brew', 'apt', 'apt-get', 'dotnet', 'make']);
/** Words that run the next word as the command. */
const WRAPPERS = new Set(['env', 'sudo', 'command', 'exec', 'nohup', 'time', 'nice', 'builtin']);
/** Shell words that start a compound command: the class is `shell <word>`. */
const SHELL_KEYWORDS = new Set(['for', 'while', 'until', 'if', 'case', 'select', 'function', '{', '[[', '!']);

/** The words of the first simple command of a shell line (quotes removed; up to `|`, `&`, `;`, a newline or `(`). */
export function firstCommandWords(line: string): string[] {
  const words: string[] = [];
  let word = '';
  let has = false;
  const push = () => {
    if (has) words.push(word);
    word = '';
    has = false;
  };
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i] as string;
    if (c === "'") {
      const close = line.indexOf("'", i + 1);
      const end = close === -1 ? line.length : close;
      word += line.slice(i + 1, end);
      has = true;
      i = end;
    } else if (c === '"') {
      i += 1;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < line.length) i += 1;
        word += line[i];
        i += 1;
      }
      has = true;
    } else if (c === '\\' && i + 1 < line.length) {
      word += line[i + 1];
      has = true;
      i += 1;
    } else if (/\s/.test(c) && c !== '\n') {
      push();
    } else if (c === '|' || c === '&' || c === ';' || c === '\n' || c === ')') {
      break;
    } else if (c === '(') {
      if (words.length === 0 && !has) return ['('];
      break;
    } else {
      word += c;
      has = true;
    }
  }
  push();
  return words;
}

/**
 * A command in a form that groups. The rule: take the first simple command of the line (up to
 * the first `|`, `&&`, `||`, `;` or newline; quotes removed); skip `NAME=value` assignments and
 * the wrappers `env`, `sudo`, `command`, `exec`, `nohup`, `time`, `nice` (with their options and,
 * for `env`, its assignments); a shell keyword (`for`, `while`, `if`, `case`, ...) or a subshell
 * gives `shell <keyword>`; otherwise the program's base name, and for a program with subcommands
 * (`git`, `npm`, `npx`, ...) the next word when it is a plain word.
 * `for n in 1 2; do rm $n; done` -> `shell for`; `cat a | grep b` -> `cat`;
 * `env VAR=1 npm test` -> `npm test`; `"/opt/my tools/run.sh" -x` -> `run.sh`.
 */
export function commandClass(command: string): string {
  const words = firstCommandWords(command.trim());
  let i = 0;
  let wrapper: string | undefined;
  const assignment = (w: string) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
  for (;;) {
    while (i < words.length && assignment(words[i] as string)) i += 1;
    const w = words[i];
    if (w === undefined || !WRAPPERS.has(w)) break;
    wrapper = w;
    i += 1;
    while (i < words.length && (words[i] as string).startsWith('-')) {
      // `env -u NAME` and `sudo -u user` take a value.
      const opt = words[i] as string;
      i += opt === '-u' || opt === '-g' || opt === '-C' ? 2 : 1;
    }
  }
  const first = words[i];
  // A wrapper alone runs itself: `env` prints the environment.
  if (first === undefined) return wrapper ?? '(empty command)';
  if (first === '(') return 'shell subshell';
  if (SHELL_KEYWORDS.has(first)) return `shell ${first}`;
  const program = first.split(/[/\\]/).pop() || first;
  const next = words[i + 1];
  return SUBCOMMAND_PROGRAMS.has(program) && next !== undefined && /^[a-z][a-z0-9:_-]*$/.test(next) ? `${program} ${next}` : program;
}

/** The tool a denied call used: the first word of its title when that is a name, else the ACP kind. */
export function toolName(title: string | undefined, kind: string | undefined): string {
  const first = title?.trim().split(/\s+/)[0];
  if (first !== undefined && /^[A-Za-z][A-Za-z0-9_]*$/.test(first)) return first;
  return kind !== undefined && kind !== '' ? kind : 'unknown';
}

/** Absolute paths in a tool call's title. */
function pathsIn(title: string): string[] {
  const out: string[] = [];
  for (const m of title.matchAll(PATH_TOKEN)) {
    const p = (m[2] as string).replace(/[.:]+$/, '');
    if (p.length > 1 && !p.startsWith('//')) out.push(p.startsWith('~') ? `/~${p.slice(1)}` : p);
  }
  return out;
}

/**
 * Where a denied tool call was aimed: `inside` the task's workspace, `outside` it (any absolute
 * path that is not under it), or `no path` (the title names none).
 */
export function toolLocation(title: string, taskId: string, roots: readonly string[] | undefined): 'inside' | 'outside' | 'no path' {
  const paths = pathsIn(title);
  if (paths.length === 0) return 'no path';
  const under = (p: string) => {
    if (roots !== undefined && roots.length > 0) return roots.some((r) => p === r || p.startsWith(r.endsWith('/') ? r : `${r}/`));
    return p.includes(`/workspaces/${taskId}/`) || p.endsWith(`/workspaces/${taskId}`);
  };
  return paths.every(under) ? 'inside' : 'outside';
}

/** Accepted outputs as text for the session, cut at `OUTPUT_LIMIT`. */
function outputsText(outputs: unknown): string | undefined {
  if (outputs === undefined) return undefined;
  const text = typeof outputs === 'string' ? outputs : JSON.stringify(outputs, null, 1).replace(/\n\s*/g, ' ');
  return cut(text.trim(), OUTPUT_LIMIT);
}

function textOf(ref: unknown): string | undefined {
  const text = str(field(ref, 'text'));
  if (text !== undefined) return text;
  const excerpt = field(ref, 'excerpt');
  const head = str(field(excerpt, 'head')) ?? '';
  const tail = str(field(excerpt, 'tail')) ?? '';
  const joined = tail === '' ? head : `${head}\n…\n${tail}`;
  return joined === '' ? undefined : joined;
}

/** The last part of a check's output (where the failure usually is). */
function outputTail(ref: unknown): string | undefined {
  const text = textOf(ref);
  if (text === undefined) return undefined;
  const t = text.trim();
  return t.length > 400 ? `…${t.slice(-399)}` : t;
}

/**
 * Every signal in `events` (one factory's log, any order of tasks; each task's events in log
 * order), in log order.
 */
export function extractSignals(events: readonly SignalEvent[], options: SignalOptions): Signal[] {
  const out: Signal[] = [];
  const stageOf = new Map<string, string>();
  const lastAnswer = new Map<string, { id: string; text: string }>();
  // Per task: when each stage was first entered (graph order), the last edge chosen, and each
  // stage's last accepted output.
  const firstEntered = new Map<string, number>();
  const lastEdge = new Map<string, { id: string; from: string; to: string; kickback: boolean; when?: string; reason?: string }>();
  const lastOutput = new Map<string, { id: string; visit?: number; text?: string }>();
  const sender = (taskId: string, stageName: string): { related: string[]; text?: string } => {
    const o = lastOutput.get(`${taskId}|${stageName}`);
    if (!o) return { related: [] };
    return { related: [o.id], ...(o.text !== undefined ? { text: `${stageName}'s accepted output${o.visit !== undefined ? ` (visit ${o.visit})` : ''}: ${o.text}` } : {}) };
  };
  // The output.rejected that follows a failed check in the same attempt is the same problem.
  const failedCheck = new Set<string>();
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  for (const e of sorted) {
    const p = e.payload;
    const stage = e.stage ?? stageOf.get(e.taskId);
    const base = (kind: SignalKind, extra: Partial<Signal> = {}): Signal => {
      const s: Signal = { kind, taskId: e.taskId, eventId: e.id, seq: e.seq, time: e.time };
      if (stage !== undefined) s.stage = stage;
      if (e.worker !== undefined) s.worker = e.worker;
      for (const [k, v] of Object.entries(extra)) if (v !== undefined) (s as unknown as Record<string, unknown>)[k] = v;
      return s;
    };
    switch (e.type) {
      case 'stage.started':
        if (e.stage !== undefined) stageOf.set(e.taskId, e.stage);
        break;
      case 'output.accepted':
        if (stage !== undefined) lastOutput.set(`${e.taskId}|${stage}`, { id: e.id, ...(num(field(p, 'visit')) !== undefined ? { visit: num(field(p, 'visit')) } : {}), ...(outputsText(field(p, 'outputs')) !== undefined ? { text: outputsText(field(p, 'outputs')) } : {}) });
        break;
      case 'gate.answered': {
        const choice = str(field(p, 'choice'));
        const text = str(field(p, 'text'));
        const words = [choice !== undefined ? `answer ${JSON.stringify(choice)}` : undefined, text].filter((w): w is string => w !== undefined && w !== '');
        lastAnswer.set(e.taskId, { id: e.id, text: words.join(': ') });
        break;
      }
      case 'edge.chosen': {
        const from = str(field(p, 'from'));
        const to = str(field(p, 'to'));
        const kickback = field(p, 'kickback') === true;
        if (from !== undefined && to !== undefined) {
          const options = field(p, 'options');
          const chosen = Array.isArray(options) ? options.find((o) => str(field(o, 'to')) === to) : undefined;
          const when = str(field(chosen, 'when'));
          const reason = str(field(p, 'reason'));
          lastEdge.set(e.taskId, { id: e.id, from, to, kickback, ...(when !== undefined ? { when } : {}), ...(reason !== undefined ? { reason } : {}) });
        }
        if (!kickback) break;
        const answer = lastAnswer.get(e.taskId);
        const sent = from !== undefined ? sender(e.taskId, from) : { related: [] };
        out.push(
          base('kickback', {
            ...(from !== undefined ? { stage: from } : {}),
            detail: `back to ${to ?? '?'}`,
            excerpt: [clip(answer?.text), sent.text].filter(Boolean).join('\n') || undefined,
            related: answer || sent.related.length > 0 ? [...(answer ? [answer.id] : []), ...sent.related] : undefined,
          }),
        );
        break;
      }
      case 'task.retried':
        out.push(base('retried', { excerpt: clip([str(field(p, 'note')), str(field(p, 'previousFailure')) && `previous failure: ${str(field(p, 'previousFailure'))}`].filter(Boolean).join('\n')) }));
        break;
      case 'task.cancelled':
        out.push(base('cancelled', { excerpt: clip(str(field(p, 'reason'))) }));
        break;
      case 'check.ran': {
        if (field(p, 'passed') !== false) break;
        failedCheck.add(`${e.taskId}|${stage ?? ''}|${num(field(p, 'visit')) ?? ''}|${num(field(p, 'attempt')) ?? ''}`);
        const command = str(field(p, 'command'));
        const exit = field(p, 'timedOut') === true ? 'timed out' : `exit ${String(field(p, 'exitCode'))}`;
        out.push(
          base('check-failed', {
            detail: str(field(p, 'name')) ?? '(unnamed check)',
            excerpt: clip([command !== undefined ? `\`${command}\` ${exit}` : exit, outputTail(field(p, 'output'))].filter(Boolean).join('\n')),
          }),
        );
        break;
      }
      case 'output.rejected': {
        const key = `${e.taskId}|${stage ?? ''}|${num(field(p, 'visit')) ?? ''}|${num(field(p, 'attempt')) ?? ''}`;
        if (failedCheck.has(key)) break;
        const reason = str(field(p, 'reason')) ?? '';
        out.push(base('output-rejected', { detail: reasonClass(reason), excerpt: clip(reason) }));
        break;
      }
      case 'edge.rejected':
      case 'gate.rejected': {
        const reason = str(field(p, 'reason')) ?? '';
        out.push(base(e.type === 'edge.rejected' ? 'edge-rejected' : 'gate-rejected', { detail: reasonClass(reason), excerpt: clip(reason) }));
        break;
      }
      case 'visit.counted': {
        const visit = num(field(p, 'visit'));
        if (stage !== undefined && !firstEntered.has(`${e.taskId}|${stage}`)) firstEntered.set(`${e.taskId}|${stage}`, e.seq);
        if (visit === undefined || visit <= 1) break;
        const counts = `visit ${visit} of ${stage ?? 'the stage'}, at most ${String(field(p, 'maxVisits'))}`;
        const edge = lastEdge.get(e.taskId);
        if (edge === undefined || edge.to !== stage) {
          out.push(base('rework', { excerpt: counts }));
          break;
        }
        // The edge led to this visit; a later re-entry (a retry) is not its doing.
        lastEdge.delete(e.taskId);
        // A kickback is a signal of its own (the person's answer); its re-entry is not counted twice.
        if (edge.kickback) break;
        const fromFirst = firstEntered.get(`${e.taskId}|${edge.from}`);
        const toFirst = firstEntered.get(`${e.taskId}|${edge.to}`);
        const backward = edge.from === edge.to || (fromFirst !== undefined && toFirst !== undefined && toFirst <= fromFirst);
        // A forward re-entry (implement -> review after review sent the work back) is the same loop.
        if (!backward) break;
        const sent = sender(e.taskId, edge.from);
        const s = base('rework', {
          stage: edge.from,
          detail: `${edge.from} -> ${edge.to}`,
          excerpt: [counts, edge.when !== undefined ? `edge taken: ${edge.when}` : undefined, edge.reason !== undefined && edge.reason !== '' ? `why: ${clip(edge.reason, 300)}` : undefined, sent.text].filter(Boolean).join('\n'),
          related: [edge.id, ...sent.related],
        });
        delete s.worker;
        out.push(s);
        break;
      }
      case 'visit.limit':
        out.push(base('visit-limit', { excerpt: `visit ${String(field(p, 'visit'))} would exceed maxVisits ${String(field(p, 'maxVisits'))}` }));
        break;
      case 'permission.decided': {
        if (field(p, 'decision') !== 'denied') break;
        const command = str(field(p, 'command'));
        const title = str(field(p, 'tool'));
        if (command !== undefined) {
          out.push(base('permission-denied', { detail: commandClass(command), target: command }));
        } else {
          const where = toolLocation(title ?? '', e.taskId, options.workspaceOf?.(e.taskId));
          const words = where === 'no path' ? 'no path' : `${where} the workspace`;
          out.push(base('permission-denied', { detail: `tool ${toolName(title, str(field(p, 'toolKind')))}, ${words}`, ...(title !== undefined ? { target: title } : {}) }));
        }
        break;
      }
      case 'task.failed': {
        const reason = str(field(p, 'reason'));
        out.push(base('task-failed', { detail: str(field(p, 'step')) ?? '(unknown step)', excerpt: clip(reason) }));
        break;
      }
      case 'error':
        out.push(base('error', { detail: str(field(p, 'during')) ?? '(unknown phase)', excerpt: clip(str(field(p, 'message'))) }));
        break;
      case 'score.recorded': {
        if (field(p, 'passed') !== false) break;
        const slug = str(field(p, 'slug'));
        if (slug === undefined || !options.improveScorers.has(slug)) break;
        const validated = field(p, 'validated') === true;
        if (!validated && options.includeUnvalidated !== true) break;
        const target = field(p, 'target');
        const kind = str(field(target, 'kind'));
        const name = str(field(target, 'name'));
        const label = str(field(p, 'label'));
        const reason = str(field(p, 'reason'));
        out.push(
          base('judge-failed', {
            ...(kind === 'stage' && name !== undefined ? { stage: name } : {}),
            ...(kind === 'worker' && name !== undefined ? { worker: name } : {}),
            detail: slug,
            excerpt: clip([label !== undefined ? `label ${JSON.stringify(label)}` : undefined, reason].filter(Boolean).join(': ')),
            unvalidated: validated ? undefined : true,
          }),
        );
        break;
      }
      default:
        break;
    }
  }
  return out;
}
