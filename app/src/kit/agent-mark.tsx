/**
 * The mark of an agent or of a model beside its name: Claude's before Claude Code, Anthropic's
 * before its models, OpenAI's before Codex and GPT models, Gemini's before its models, Antigravity's
 * and OpenCode's before those agents, and a plain tile with two letters before any other. A model
 * has the mark of its maker, whichever agent runs it. The words beside a mark name it, so it is
 * hidden from a screen reader.
 *
 * The marks are trademarks of their owners (Anthropic, OpenAI, Google, OpenCode) and stand here
 * only to name the agent or the model each belongs to. Those of `agent-marks/` are their owners'
 * files, unchanged: Gemini's from https://gemini.google/overview/, Antigravity's from
 * https://antigravity.google/press and OpenCode's from https://opencode.ai/brand. They are drawn as
 * images: the ids in one would clash with those of another in the page. OpenCode's has a file for
 * light and one for dark, and is 16 by 20 pixels and never smaller.
 */
import antigravity from "./agent-marks/antigravity.svg";
import gemini from "./agent-marks/gemini.svg";
import opencodeDark from "./agent-marks/opencode-dark.svg";
import opencodeLight from "./agent-marks/opencode-light.svg";
import "./agent-mark.css";
import { modelName, modelParts } from "./model-name.ts";
import { Tooltip } from "./tooltip.tsx";

const MARKS = {
  anthropic: {
    box: "0 -3 46 52",
    path: "M32.73 7h-6.945L38.45 39h6.945L32.73 7ZM12.665 7 0 39h7.082l2.59-6.72h13.25l2.59 6.72h7.082L19.929 7h-7.264Zm-.702 19.337 4.334-11.246 4.334 11.246h-8.668Z",
  },
  openai: {
    box: "0 0 24 24",
    path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
  },
  claude: {
    box: "0 0 24 24",
    path: "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z",
  },
} satisfies Record<string, { readonly box: string; readonly path: string }>;

const FILES = { antigravity, gemini } satisfies Record<string, string>;

type MarkName = keyof typeof MARKS | keyof typeof FILES | "opencode";

/** The agents with a mark, by their names in the factory's files. */
const AGENTS = new Map<string, MarkName>([
  ["claude-code", "claude"],
  ["codex", "openai"],
  ["antigravity", "antigravity"],
  ["opencode", "opencode"],
]);
/** What the agents with a mark are called; any other is called by its name in those files. */
const AGENT_NAMES = new Map([
  ["claude-code", "Claude Code"],
  ["codex", "Codex"],
  ["antigravity", "Antigravity"],
  ["opencode", "OpenCode"],
]);

/** What an agent is called in a line of text. */
export const agentName = (adapter: string) =>
  AGENT_NAMES.get(adapter) ?? adapter;

/** Who makes the models of an agent that runs those of one maker only. */
const MAKERS = new Map<string, MarkName>([
  ["claude-code", "anthropic"],
  ["codex", "openai"],
]);
/** Who made a model: how its id begins says it, or else its agent; undefined where neither does. */
function makerOf(model: string, adapter: string | undefined) {
  if (/^(anthropic\/|claude-)/.test(model)) return "anthropic";
  if (/^(openai\/|gpt-)/.test(model)) return "openai";
  if (/^(google\/|gemini-)/.test(model)) return "gemini";
  return MAKERS.get(adapter ?? "");
}

const lettersOf = (name: string) =>
  [...name.replaceAll(/[^\p{L}\p{N}]/gu, "")]
    .slice(0, 2)
    .join("")
    .toLowerCase();

const Picture = (props: {
  readonly src: string;
  readonly on?: "light" | "dark";
}) => <img src={props.src} alt="" data-on={props.on} />;

function Drawn({ name }: { readonly name: MarkName }) {
  if (name === "opencode")
    return (
      <span className="kit-agent-mark" aria-hidden="true" data-mark={name}>
        <Picture src={opencodeLight} on="light" />
        <Picture src={opencodeDark} on="dark" />
      </span>
    );
  if (name === "gemini" || name === "antigravity")
    return (
      <span className="kit-agent-mark" aria-hidden="true" data-mark={name}>
        <Picture src={FILES[name]} />
      </span>
    );
  const { box, path } = MARKS[name];
  return (
    <svg
      className="kit-agent-mark"
      viewBox={box}
      aria-hidden="true"
      data-mark={name}
    >
      <path d={path} />
    </svg>
  );
}

/** The letters are drawn by the stylesheet: they are in no copied text and in no search of the page. */
const Tile = ({ letters }: { readonly letters: string }) => (
  <span className="kit-agent-tile" aria-hidden="true" data-letters={letters} />
);

/** The name that stands in place of a mark on a line that is too low for it; none where the mark fits. */
export const nameWhereLow = (adapter: string): string | undefined =>
  AGENTS.get(adapter) === "opencode" ? agentName(adapter) : undefined;

/** Before an agent's name in a line of text. */
export function AgentMark(props: {
  readonly adapter: string;
  /** The line is lower than OpenCode's mark, whose name then stands without it. */
  readonly low?: boolean;
}) {
  const { adapter, low = false } = props;
  const name = AGENTS.get(adapter);
  if (low && nameWhereLow(adapter) !== undefined) return null;
  return name === undefined ? (
    <Tile letters={lettersOf(adapter)} />
  ) : (
    <Drawn name={name} />
  );
}

/** Before a model's name in a line of text. */
export function ModelMark(props: {
  readonly model: string;
  /** The agent that runs it, where that is known. */
  readonly adapter?: string | undefined;
}) {
  const { model, adapter } = props;
  const name = makerOf(model, adapter);
  // An id may begin with who serves the model: the letters are of the model.
  return name === undefined ? (
    <Tile letters={lettersOf(model.slice(model.lastIndexOf("/") + 1))} />
  ) : (
    <Drawn name={name} />
  );
}

/** Before the row of an agent: a box with its mark, or with its letters. */
export function AgentBox({ adapter }: { readonly adapter: string }) {
  const name = AGENTS.get(adapter);
  return (
    <span
      className="kit-agent-box"
      aria-hidden="true"
      data-letters={name === undefined ? lettersOf(adapter) : undefined}
    >
      {name !== undefined && <Drawn name={name} />}
    </span>
  );
}

/** A model by its everyday name, with its id as the title; one without such a name is its id. */
export function ModelName({ id }: { readonly id: string }) {
  const name = modelName(id);
  return name === id ? <code>{id}</code> : <span title={id}>{name}</span>;
}

/** A line of words with each model in it by its everyday name, and its id as the title. */
export const ModelWords = ({ text }: { readonly text: string }) =>
  modelParts(text).map(({ 0: part, index }) =>
    modelName(part) === part ? part : <ModelName key={index} id={part} />,
  );

/** A model on a line of its own: its mark, and its name in the face of the text around it. */
export const ModelLine = (props: {
  readonly id: string;
  /** The agent that runs it, where that is known. */
  readonly adapter?: string | undefined;
}) => (
  // Its id is the title of all of it: a name that is cut is whole there.
  <span className="kit-model-line" title={props.id}>
    <ModelMark model={props.id} adapter={props.adapter} />
    <ModelName id={props.id} />
  </span>
);

/** Whether an agent has a mark: one without is named by letters, and beside them in words. */
export const hasMark = (adapter: string): boolean => AGENTS.has(adapter);

/** An agent by its mark alone, which names it when it is pointed at or has the focus. */
export function AgentAlone({ adapter }: { readonly adapter: string }) {
  const agent = agentName(adapter);
  return (
    <Tooltip text={agent} stays>
      <span
        className="kit-agent-alone"
        role="img"
        aria-label={agent}
        tabIndex={0}
      >
        <AgentMark adapter={adapter} />
      </span>
    </Tooltip>
  );
}

/** Who did it, on a line: the agent's mark, which names it when it is pointed at, and its model. */
export function RanOn(props: {
  readonly adapter: string;
  readonly model: string;
}) {
  const { adapter, model } = props;
  return (
    <span className="kit-ran-on">
      <AgentAlone adapter={adapter} />
      <ModelName id={model} />
    </span>
  );
}
