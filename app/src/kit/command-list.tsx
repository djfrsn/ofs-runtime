/**
 * A list to go somewhere by typing a part of its name, over the page. cmdk in Base UI's dialog:
 * cmdk's own dialog adds a <style> element, which the policy refuses.
 */
import { Dialog as Base } from "@base-ui/react/dialog";
import { Command as Cmdk } from "cmdk";
import type { RefObject } from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./command-list.css";
import "./overlay.css";

interface CommandChoice {
  /** Told to `onChoose`; no other choice of the list has it. */
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
}

export interface CommandGroup {
  readonly title: string;
  readonly choices: readonly CommandChoice[];
}

function Group(props: {
  readonly group: CommandGroup;
  readonly onChoose: (id: string) => void;
}) {
  const { group, onChoose } = props;
  return (
    <Cmdk.Group heading={group.title} className="kit-command-group">
      {group.choices.map(({ id, label, icon }) => (
        <Cmdk.Item
          key={id}
          // Two things may have one name, and cmdk tells them apart by this.
          value={`${label} ${id}`}
          className="kit-command-choice"
          onSelect={() => onChoose(id)}
        >
          <Icon name={icon} />
          <span className="kit-command-label">{label}</span>
        </Cmdk.Item>
      ))}
    </Cmdk.Group>
  );
}

export function CommandList(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** What it is, for someone who does not see it. */
  readonly title: string;
  readonly placeholder: string;
  readonly groups: readonly CommandGroup[];
  /** Told the choice after the list has been closed. */
  readonly onChoose: (id: string) => void;
  /** Shows it in this element, and not over the page, for the workbench. */
  readonly stage?: RefObject<HTMLElement | null>;
}) {
  const { open, onOpenChange, title, placeholder, groups, onChoose } = props;
  const { stage } = props;
  const staged = stage !== undefined;
  const choose = (id: string) => {
    onOpenChange(false);
    onChoose(id);
  };
  return (
    <Base.Root
      open={open}
      onOpenChange={onOpenChange}
      modal={!staged}
      disablePointerDismissal={staged}
    >
      <Base.Portal container={stage}>
        <Base.Backdrop className="kit-backdrop" />
        <Base.Popup
          className="kit-dialog kit-command-list"
          initialFocus={!staged}
        >
          <Base.Title className="kit-spoken">{title}</Base.Title>
          <Cmdk label={title} loop>
            <Cmdk.Input className="kit-input" placeholder={placeholder} />
            <Cmdk.List className="kit-command-choices" label={title}>
              <Cmdk.Empty>
                {/* A list box holds options and nothing else, so this is one that cannot be chosen. */}
                <div
                  role="option"
                  aria-disabled
                  aria-selected={false}
                  className="kit-command-none"
                >
                  Nothing has this in its name. Try a shorter part of it.
                </div>
              </Cmdk.Empty>
              {groups.map((group) => (
                <Group key={group.title} group={group} onChoose={choose} />
              ))}
            </Cmdk.List>
          </Cmdk>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
