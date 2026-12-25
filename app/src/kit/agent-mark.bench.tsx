import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { AgentBox, AgentMark, ModelMark, RanOn } from "./agent-mark.tsx";
import { Setting } from "./settings.tsx";
import { PlainMono } from "./worker-parts.tsx";

const AGENTS = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
  "made-up-harness",
];

const MODELS = [
  { adapter: "claude-code", model: "opus" },
  { adapter: "codex", model: "gpt-made-up" },
  { adapter: "opencode", model: "anthropic/claude-made-up" },
  { adapter: "opencode", model: "example/qwen-coder" },
  { adapter: "antigravity", model: "gemini-made-up" },
  { adapter: "antigravity", model: "claude-made-up" },
];

const RAN = [
  { adapter: "claude-code", model: "claude-sonnet-5-6" },
  { adapter: "codex", model: "gpt-5.6-luna" },
  { adapter: "opencode", model: "moonshotai/kimi-k3" },
  { adapter: "house-harness", model: "house-large-2" },
];

const AGENT_MARK_STATES: readonly BenchState[] = [
  {
    name: "Before the names of agents",
    draw: () =>
      AGENTS.map((adapter) => (
        <p key={adapter}>
          <PlainMono text={adapter} before={<AgentMark adapter={adapter} />} />
        </p>
      )),
  },
  {
    name: "Before the names of models",
    draw: () =>
      MODELS.map(({ adapter, model }) => (
        <p key={model}>
          <PlainMono
            text={model}
            before={<ModelMark adapter={adapter} model={model} />}
          />
        </p>
      )),
  },
  {
    name: "In a box, before the row of an agent",
    draw: () =>
      AGENTS.map((adapter) => (
        <Setting
          key={adapter}
          label={adapter}
          mono
          before={<AgentBox adapter={adapter} />}
        />
      )),
  },
  {
    name: "Who did it, with the model's everyday name",
    draw: () =>
      RAN.map((ran) => (
        <p key={ran.model}>
          <RanOn {...ran} />
        </p>
      )),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "agent-mark",
    title: "Agent mark",
    // After the heatmap, with the other parts of a table's cell.
    order: 393,
    states: AGENT_MARK_STATES,
  },
];
