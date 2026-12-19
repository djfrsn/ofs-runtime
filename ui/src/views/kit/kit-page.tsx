/**
 * The kit (`#/kit`): every component of the kit in each of its states, on one page, so a theme
 * author sees the whole surface at once. Switch the theme in the header to compare.
 */
import { TASK_STATUSES } from "../../format.ts";
import { Badge, CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import { Charts } from "./kit-charts.tsx";
import { ThemeChecks } from "./kit-checks.tsx";
import { Controls } from "./kit-controls.tsx";
import { Icons } from "./kit-icons.tsx";
import { Compositions, Messages } from "./kit-messages.tsx";
import { Group, Specimen } from "./kit-parts.tsx";
import { States } from "./kit-states.tsx";
import { Structure } from "./kit-structure.tsx";

const SWATCHES = [
  ["page", "bg-page"],
  ["surface", "bg-surface"],
  ["surface-alt", "bg-surface-alt"],
  ["line", "bg-line"],
  ["line-strong", "bg-line-strong"],
  ["ink", "bg-ink"],
  ["ink-2", "bg-ink-2"],
  ["muted", "bg-muted"],
  ["faint", "bg-faint"],
  ["accent", "bg-accent"],
  ["accent-ink", "bg-accent-ink"],
  ["accent-tint", "bg-accent-tint"],
  ["accent-line", "bg-accent-line"],
] as const;

const SIZES = [
  ["xs", "text-xs"],
  ["sm", "text-sm"],
  ["base", "text-base"],
  ["md", "text-md"],
  ["lg", "text-lg"],
  ["xl", "text-xl"],
] as const;

function Tokens() {
  return (
    <Group id="kit-tokens" title="Tokens">
      <Specimen name="colour">
        {SWATCHES.map(([name, className]) => (
          <span
            key={name}
            className="flex flex-col items-center gap-3xs text-xs"
          >
            <span
              aria-hidden="true"
              className={`size-10 rounded-sm frame border-line ${className}`}
            />
            {name}
          </span>
        ))}
      </Specimen>
      <Specimen name="type scale">
        {SIZES.map(([name, className]) => (
          <span key={name} className={className}>
            {name} Aa
          </span>
        ))}
        <code className="text-sm">code: ofs answer g-1 yes</code>
      </Specimen>
    </Group>
  );
}

function Badges() {
  return (
    <Group id="kit-badges" title="Badges">
      <Specimen name="Badge">
        <Badge>neutral</Badge>
        <Badge tone="accent" icon="person">
          person
        </Badge>
        <Badge tone="outline" mono>
          yes
        </Badge>
        <Badge tone="neutral" icon="code">
          not a person
        </Badge>
        <CountBadge count={3} what="open gates" />
        <CountBadge count={0} what="failed tasks" />
        <Badge slot="kit-own-badge" tone="outline" icon="kit">
          slot="kit-own-badge"
        </Badge>
      </Specimen>
      <Specimen name="StatusBadge">
        {TASK_STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
        <StatusBadge status="running" stale />
      </Specimen>
      <Specimen name="StatusBadge with meaning">
        <StatusBadge status="failed" meaning />
      </Specimen>
      <Specimen name="StatusBadge wrap, in a narrow cell">
        <span className="w-40 frame border-line p-2xs">
          <StatusBadge status="running" stale wrap />
        </span>
      </Specimen>
    </Group>
  );
}

export function KitPage() {
  return (
    <>
      <ViewTitle>Kit</ViewTitle>
      <p className="m-0 mt-xs max-w-180 text-muted">
        Every component of the kit in each of its states. Switch the theme in
        the header to see the same surface in another look; each part carries a
        data-slot name a theme can target.
      </p>
      <Tokens />
      <Badges />
      <Icons />
      <States />
      <Controls />
      <Structure />
      <Charts />
      <Messages />
      <Compositions />
      <ThemeChecks />
    </>
  );
}
