/** The plugin's side of the protocol: collects what `activate` declares and answers the host. */
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { isObject, isString, stringList } from "../../load/json.js";
import type { Json, JsonObject } from "../../model/types.js";
import type { PublishedEvent } from "../../published/events.js";
import {
  API_VERSION,
  type Declarations,
  type DeliveryAnswer,
  type EventType,
  type FactoryIdentity,
  type JobAnswer,
  type JobDeclaration,
  type PluginRecord,
  type ViewDeclaration,
} from "../protocol.js";

/** What a handler may give back: nothing, or records for the host to keep. */
type Handled = void | PluginRecord | readonly PluginRecord[];

/** Called once for each delivered event of its type, in the order of the factory's log. */
type EventHandler = (event: PublishedEvent) => Handled | Promise<Handled>;

export interface PluginJob extends JobDeclaration {
  /**
   * Called when the job is due (docs/plugins.md, "Jobs"), with the checkpoint it last returned, or
   * `null` before that. A run whose answer was not kept is repeated from the same checkpoint, so it
   * gives its records the same ids again.
   */
  readonly run: (checkpoint: Json) => JobAnswer | Promise<JobAnswer>;
}

/** What `activate` gets. */
export interface PluginContext {
  /** The factory this process was started for. */
  readonly factory: FactoryIdentity;
  /** The permissions granted. */
  readonly permissions: readonly string[];
  readonly events: {
    /**
     * The type has to be one the manifest's `events` name. An event may be delivered again
     * (docs/plugins.md, "Deliveries"), so a handler does the same when it sees one twice.
     */
    subscribe(type: EventType, handler: EventHandler): void;
  };
  readonly jobs: { register(job: PluginJob): void };
  readonly views: { register(view: ViewDeclaration): void };
}

export interface PluginDefinition {
  /** Declares what the plugin does. Called once in each process, before anything else. */
  activate(ctx: PluginContext): void | Promise<void>;
}

/** What the loop reads, writes and ends; the process's own in a plugin. */
interface Wires {
  readonly input: Readable;
  readonly output: Writable;
  readonly errors: Writable;
  exit(code: number): void;
}

const REGISTER_ID = "register";

/** The host sends published events, each checked against its schema; this looks at the type only. */
const isPublished = (event: Json): event is Json & PublishedEvent =>
  isObject(event) && isString(event["type"]);

/** Everything `activate` declared, with the functions that will handle it. */
class Activation implements PluginContext {
  readonly factory: FactoryIdentity;
  readonly permissions: readonly string[];
  private readonly handlers = new Map<EventType, EventHandler>();
  private readonly jobList: PluginJob[] = [];
  private readonly viewList: ViewDeclaration[] = [];

  readonly events = {
    subscribe: (type: EventType, handler: EventHandler) => {
      if (this.handlers.has(type))
        throw new Error(`subscribed to ${type} twice`);
      this.handlers.set(type, handler);
    },
  };
  readonly jobs = {
    register: (job: PluginJob) => void this.jobList.push(job),
  };
  readonly views = {
    register: (view: ViewDeclaration) => void this.viewList.push(view),
  };

  constructor(params: JsonObject) {
    const { id, name } = isObject(params["factory"]) ? params["factory"] : {};
    this.factory = {
      id: isString(id) ? id : "",
      name: isString(name) ? name : "",
    };
    this.permissions = stringList(params["permissions"]);
  }

  /** Runs the handlers of a delivery's events, one after the other, and gathers their records. */
  async deliver(events: readonly Json[]): Promise<PluginRecord[]> {
    const records: PluginRecord[] = [];
    for (const event of events) {
      if (!isPublished(event)) continue;
      const handled = await this.handlers.get(event.type)?.(event);
      if (handled !== undefined) records.push(...[handled].flat());
    }
    return records;
  }

  /** Runs a job; undefined when none of this id is registered. */
  async runJob(id: Json, checkpoint: Json): Promise<JobAnswer | undefined> {
    return this.jobList.find((job) => job.id === id)?.run(checkpoint);
  }

  /** The parameters of `register`: the declarations, without their functions. */
  declarations(): Declarations {
    return {
      events: [...this.handlers.keys()],
      jobs: this.jobList.map(({ id, interval }) => ({ id, interval })),
      views: this.viewList,
    };
  }
}

/** A message to the host, without the field every one has. */
type Message =
  | { id: Json; result: Json | DeliveryAnswer | JobAnswer }
  | { id: Json; error: { code: number; message: string } }
  | { id: string; method: string; params: Declarations };

export function serve(definition: PluginDefinition, wires: Wires): void {
  const send = (message: Message, then?: () => void) => {
    const line = `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`;
    wires.output.write(line, then);
  };
  const crash = (error: unknown) => {
    const text =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    wires.errors.write(`${text}\n`, () => wires.exit(1));
  };

  let activation: Activation | undefined;

  const initialize = async (id: Json, given: Json | undefined) => {
    const params = isObject(given) ? given : {};
    if (params["apiVersion"] !== API_VERSION) {
      const message = `the plugin speaks version ${API_VERSION} of the interface`;
      send({ id, error: { code: -32602, message } });
      return;
    }
    send({ id, result: { apiVersion: API_VERSION } });
    const starting = new Activation(params);
    await definition.activate(starting);
    activation = starting;
    send({
      id: REGISTER_ID,
      method: "register",
      params: starting.declarations(),
    });
  };

  const deliver = async (id: Json, given: Json | undefined) => {
    const events = isObject(given) ? given["events"] : undefined;
    if (activation === undefined || !Array.isArray(events)) {
      const message = "events.deliver needs events, after initialize";
      send({ id, error: { code: -32602, message } });
      return;
    }
    send({ id, result: { records: await activation.deliver(events) } });
  };

  const runJob = async (id: Json, given: Json | undefined) => {
    const { job = null, checkpoint = null } = isObject(given) ? given : {};
    const result = await activation?.runJob(job, checkpoint);
    if (result !== undefined) {
      send({ id, result });
      return;
    }
    const message = `no job ${JSON.stringify(job)} is registered that returned { records, checkpoint }`;
    send({ id, error: { code: -32602, message } });
  };

  const take = async (line: string) => {
    const message: unknown = JSON.parse(line);
    if (!isObject(message)) return;
    const { id = null, method, error } = message;
    if (method === "initialize") await initialize(id, message["params"]);
    else if (method === "events.deliver") await deliver(id, message["params"]);
    else if (method === "jobs.run") await runJob(id, message["params"]);
    else if (method === "shutdown")
      send({ id, result: null }, () => wires.exit(0));
    else if (isString(method))
      send({ id, error: { code: -32601, message: `no method ${method}` } });
    else if (id === REGISTER_ID && isObject(error))
      throw new Error(`the host refused register: ${String(error["message"])}`);
  };

  const lines = createInterface({ input: wires.input });
  lines.on("line", (line) => void take(line).catch(crash));
  // The host is gone.
  lines.on("close", () => wires.exit(0));
}
