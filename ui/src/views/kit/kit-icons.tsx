/** Kit page: every icon by name, each status symbol, and a symbol a view draws in the kit's frame. */
import type { ReactNode } from "react";
import { TASK_STATUSES } from "../../format.ts";
import { STROKE } from "../../kit/icon-stroke.ts";
import { ICON_NAMES, Icon, IconFrame, StatusIcon } from "../../kit/icons.tsx";
import { Group, Specimen } from "./kit-parts.tsx";

function Named(props: { readonly name: string; readonly children: ReactNode }) {
  return (
    <span className="inline-flex w-30 items-center gap-2xs text-xs text-muted">
      {props.children}
      <code className="truncate">{props.name}</code>
    </span>
  );
}

export function Icons() {
  return (
    <Group id="kit-icons" title="Icons">
      <Specimen name="Icon: every name">
        {ICON_NAMES.map((name) => (
          <Named key={name} name={name}>
            <Icon name={name} size={16} />
          </Named>
        ))}
      </Specimen>
      <Specimen name="StatusIcon">
        {TASK_STATUSES.map((status) => (
          <Named key={status} name={status}>
            <StatusIcon status={status} size={16} />
          </Named>
        ))}
      </Specimen>
      <Specimen name="IconFrame: a symbol a view draws itself">
        <Named name="own-hourglass">
          <IconFrame name="own-hourglass" size={16}>
            <path
              d="M4 2h8M4 14h8M5 2c0 4 6 4 6 6s-6 2-6 6M11 2c0 4-6 4-6 6"
              {...STROKE}
            />
          </IconFrame>
        </Named>
      </Specimen>
    </Group>
  );
}
