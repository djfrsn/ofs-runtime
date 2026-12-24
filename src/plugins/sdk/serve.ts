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
  type MeasureDeclaration,
  type PluginRecord,
  type RecordPage,
  type RecordQuery,
  type SettingValue,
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
  /**
   * The settings the manifest declares, by name, each with what a person set or its default. One
   * that has neither is absent; a required one always has a value.
   */
  readonly settings: Readonly<Record<string, SettingValue>>;
  /**
   * The credentials the manifest declares, by name. All of them are there while the plugin runs for
   * a delivery or a job, and none when `ofs plugin doctor` starts it: use one in a handler, never
   * in `activate`. An answer that holds the value of one is refused.
   */
  readonly credentials: Readonly<Record<string, string>>;
  readonly records: {
    /**
     * A page of the records this plugin handed the host for this factory; `next`, when there is
     * one, is the `cursor` of the page after it. For a handler or a `run`, not for `activate`. What
     * the answer in the making will hold is not among them yet.
     */
    read(query?: RecordQuery): Promise<RecordPage>;
  };
  readonly events: {
    /**
     * The type has to be one the manifest's `events` name. An event may be delivered again
     * (docs/plugins.md, "Deliveries"), so a handler does the same when it sees one twice.
     */
    subscribe(type: EventType, handler: EventHandler): void;
  };
  readonly jobs: { register(job: PluginJob): void };
  readonly views: { register(view: ViewDeclaration): void };
  /**
   * A handler or a job then answers with a `MeasureRecord` for each task that has a value. The host
   * makes every number of them, for the range a person looks at (docs/plugins.md, "Measures").
   */
  readonly measures: { register(measure: MeasureDeclaration): void };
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

/** What the host sends is checked there; these look at its outer form only. */
const isSettings = (
  given: Json | undefined,
): given is JsonObject & Record<string, SettingValue> => isObject(given);
const isCredentials = (
  given: Json | undefined,
): given is JsonObject & Record<string, string> => isObject(given);
const isPage = (given: Json | undefined): given is JsonObject & RecordPage =>
  isObject(given) && Array.isArray(given["records"]);

/** The host sends published events, each checked against its schema; this looks at the type only. */
const isPublished = (event: Json): event is Json & PublishedEvent =>
  isObject(event) && isString(event["type"]);

/** Everything `activate` declared, with the functions that will handle it. */
class Activation implements PluginContext {
  readonly factory: FactoryIdentity;
  readonly permissions: readonly string[];
  readonly settings: PluginContext["settings"];
  readonly credentials: PluginContext["credentials"];
  readonly records: PluginContext["records"];
  private readonly handlers = new Map<EventType, EventHandler>();
  private readonly jobList: PluginJob[] = [];
  private readonly viewList: ViewDeclaration[] = [];
  private readonly measureList: MeasureDeclaration[] = [];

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
  readonly measures = {
    register: (measure: MeasureDeclaration) =>
      void this.measureList.push(measure),
  };

  constructor(params: JsonObject, read: PluginContext["records"]["read"]) {
    const { id, name } = isObject(params["factory"]) ? params["factory"] : {};
    this.factory = {
      id: isString(id) ? id : "",
      name: isString(name) ? name : "",
    };
    this.permissions = stringList(params["permissions"]);
    const { settings, credentials } = params;
    this.settings = isSettings(settings) ? settings : {};
    this.credentials = isCredentials(credentials) ? credentials : {};
    this.records = { read };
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
      // A host from before measures refuses the field, so it is sent by a plugin that has one.
      ...(this.measureList.length > 0 && { measures: this.measureList }),
    };
  }
}

/** A message to the host, without the field every one has. */
type Message =
  | { id: Json; result: Json | DeliveryAnswer | JobAnswer }
  | { id: Json; error: { code: number; message: string } }
  | { id: string; method: "records.read"; params: RecordQuery }
  | { id: string; method: string; params: Declarations };

/** Who waits for the answer to a request of the plugin. */
interface Asked {
  answered(page: RecordPage): void;
  refused(why: Error): void;
}

/** The plugin's requests for its records: one at a time, however many a handler makes at once. */
class RecordReader {
  private readonly send: (message: Message) => void;
  private readonly asked = new Map<Json, Asked>();
  private last: Promise<unknown> = Promise.resolve();
  private count = 0;

  constructor(send: (message: Message) => void) {
    this.send = send;
  }

  readonly read = (query: RecordQuery = {}): Promise<RecordPage> => {
    const page = this.last.then(() => this.ask(query));
    this.last = page.catch(() => undefined);
    return page;
  };

  private ask(params: RecordQuery): Promise<RecordPage> {
    this.count += 1;
    const id = `records-${this.count}`;
    return new Promise((answered, refused) => {
      this.asked.set(id, { answered, refused });
      this.send({ id, method: "records.read", params });
    });
  }

  /** Takes an answer of the host; does nothing when it is to no request for records. */
  take({ id = null, result, error }: JsonObject): void {
    const asked = this.asked.get(id);
    this.asked.delete(id);
    if (isPage(result)) asked?.answered(result);
    else {
      const why = isObject(error) ? String(error["message"]) : "no records";
      asked?.refused(new Error(`the host refused records.read: ${why}`));
    }
  }
}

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

  const reader = new RecordReader((message) => send(message));
  let activation: Activation | undefined;

  const initialize = async (id: Json, given: Json | undefined) => {
    const params = isObject(given) ? given : {};
    if (params["apiVersion"] !== API_VERSION) {
      const message = `the plugin speaks version ${API_VERSION} of the interface`;
      send({ id, error: { code: -32602, message } });
      return;
    }
    send({ id, result: { apiVersion: API_VERSION } });
    const starting = new Activation(params, reader.read);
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
    else reader.take(message);
  };

  const lines = createInterface({ input: wires.input });
  lines.on("line", (line) => void take(line).catch(crash));
  // The host is gone.
  lines.on("close", () => wires.exit(0));
}
