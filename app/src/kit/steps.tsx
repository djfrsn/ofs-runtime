/**
 * Rows with a small mark: what happened to a thing in turn (its history), or what was checked of
 * it. A row that the control room cannot fill yet is drawn off and says "Not built yet".
 */
import type { ReactNode } from "react";
import "./steps.css";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export interface Step {
  readonly id: string;
  readonly icon: IconName;
  /** The colour of its mark: a check that held, or one that did not. Grey without it. */
  readonly tone?: "ok" | "fail" | undefined;
  readonly title: string;
  /** Under the title: who, where, when; or what the check means. */
  readonly note?: string | undefined;
  /** Before the note, with a mark of its own: who did it. */
  readonly lead?: ReactNode;
  /** Drawn and not built yet. */
  readonly off?: boolean;
}

function Row({ step }: { readonly step: Step }) {
  const { icon, tone, title, lead, note, off = false } = step;
  return (
    <li className="kit-step" data-tone={tone} aria-disabled={off || undefined}>
      <span className="kit-step-mark">
        <Icon name={icon} size="small" />
      </span>
      <div className="kit-step-words">
        {off ? (
          <Tooltip text="Not built yet">
            <span className="kit-step-title" tabIndex={0}>
              {title}
              <span className="kit-spoken">: not built yet</span>
            </span>
          </Tooltip>
        ) : (
          <div className="kit-step-title">{title}</div>
        )}
        {note !== undefined && note !== "" && (
          <div className="kit-step-note">
            {lead !== undefined && <>{lead} · </>}
            {note}
          </div>
        )}
      </div>
    </li>
  );
}

export const StepList = (props: {
  readonly label: string;
  /** `checks`: each row is a sentence about the thing, with what it means under it. */
  readonly look?: "checks";
  readonly steps: readonly Step[];
}) => (
  <ul className="kit-steps" data-look={props.look} aria-label={props.label}>
    {props.steps.map((step) => (
      <Row key={step.id} step={step} />
    ))}
  </ul>
);
