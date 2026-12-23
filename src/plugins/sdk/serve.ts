/** The plugin's side of the protocol: collects what `activate` declares and answers the host. */
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { isObject, isString, stringList } from "../../load/json.js";
import type { Json, JsonObject } from "../../model/types.js";
import {
  API_VERSION,
  type Declarations,
  type EventType,
  type FactoryIdentity,
  type JobDeclaration,
  type ViewDeclaration,
} from "../protocol.js";

/** An event as a handler will get it; its other fields are typed here once events are delivered. */
interface PluginEvent {
  readonly type: EventType;
}

type EventHandler = (event: PluginEvent) => void | Promise<void>;

interface PluginJob extends JobDeclaration {
  /** Not called yet: the host does not run jobs. */
  readonly run: () => void | Promise<void>;
}

/** What `activate` gets. */
export interface PluginContext {
  /** The factory this process was started for. */
  readonly factory: FactoryIdentity;
  /** The permissions granted. */
  readonly permissions: readonly string[];
  readonly events: {
    /** The handler is not called yet: the host does not deliver events. */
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
  | { id: Json; result: Json }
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

  const initialize = async (id: Json, given: Json | undefined) => {
    const params = isObject(given) ? given : {};
    if (params["apiVersion"] !== API_VERSION) {
      const message = `the plugin speaks version ${API_VERSION} of the interface`;
      send({ id, error: { code: -32602, message } });
      return;
    }
    send({ id, result: { apiVersion: API_VERSION } });
    const activation = new Activation(params);
    await definition.activate(activation);
    const declared = activation.declarations();
    send({ id: REGISTER_ID, method: "register", params: declared });
  };

  const take = async (line: string) => {
    const message: unknown = JSON.parse(line);
    if (!isObject(message)) return;
    const { id = null, method, error } = message;
    if (method === "initialize") await initialize(id, message["params"]);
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
