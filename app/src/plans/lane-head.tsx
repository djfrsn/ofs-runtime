/** The head of a lane: its name, and what can be done with the lane. Its name is a field in its place. */
import type { MenuAction } from "../kit/action-menu.tsx";
import { IconButton } from "../kit/button.tsx";
import { Icon } from "../kit/icon.tsx";
import { SlotStepper, slotWords } from "../kit/slot-stepper.tsx";
import { NameField } from "./name-field.tsx";
import type { Slots } from "./use-slots.ts";

/** What the button of a lane's menu is found by. */
export const laneGrip = (lane: string) => `lane ${lane}`;

/** The same of the button that asks for a new lane. */
export const NEW_LANE = "new lane";

export interface LaneActs {
  readonly onPause: (lane: string, pause: boolean) => void;
  readonly onRename: (lane: string) => void;
  /** Every lane in the order they are to stand in, and the one that moved. */
  readonly onOrder: (lanes: readonly string[], moved: string) => void;
  readonly onDelete: (lane: string) => void;
}

/** On a phone the lanes stand under each other, so there one moves up and down. */
const isPhone = (at: HTMLElement) =>
  getComputedStyle(at).getPropertyValue("--ofs-phone").trim() === "1";

export function laneActions(
  at: HTMLElement,
  { lane, paused }: { readonly lane: string; readonly paused: boolean },
  lanes: readonly string[],
  acts: LaneActs,
): MenuAction[] {
  const place = lanes.indexOf(lane);
  const phone = isPhone(at);
  const move = (by: -1 | 1, label: string, icon: MenuAction["icon"]) => {
    const beside = lanes[place + by];
    if (beside === undefined) return [];
    const order = lanes.toSpliced(place, 1).toSpliced(place + by, 0, lane);
    const onAct = () => acts.onOrder(order, lane);
    return [{ label, icon, takesFocus: true, onAct }];
  };
  return [
    {
      label: paused ? "Resume lane" : "Pause lane",
      icon: paused ? "play" : "pause",
      onAct: () => acts.onPause(lane, !paused),
    },
    {
      label: "Rename",
      icon: "pencil",
      takesFocus: true,
      onAct: () => acts.onRename(lane),
    },
    ...(phone
      ? [...move(-1, "Move up", "higher"), ...move(1, "Move down", "open")]
      : [...move(-1, "Move left", "back"), ...move(1, "Move right", "on")]),
    {
      label: "Delete lane",
      icon: "bin",
      takesFocus: true,
      onAct: () => acts.onDelete(lane),
    },
  ];
}

/** How many slots a lane has, with the steps for who may change that. */
function LaneSlots(props: {
  readonly lane: string;
  readonly has: ReturnType<Slots["laneOf"]>;
}) {
  const { lane, has } = props;
  const { slots, most, set } = has;
  if (set === undefined)
    return <span className="ofs-queue-lane-slots">{slotWords(slots)}</span>;
  return (
    <SlotStepper
      look="words"
      of={`for ${lane}`}
      value={slots}
      least={0}
      most={most}
      onChange={set}
    />
  );
}

export function LaneHead(props: {
  readonly lane: string;
  /** None where the server does not say. */
  readonly slots: Slots | undefined;
  readonly may: boolean;
  readonly onMenu: (at: HTMLElement) => void;
}) {
  const { lane, slots, may, onMenu } = props;
  return (
    <div className="ofs-queue-lane">
      <h3>{lane}</h3>
      <span className="ofs-queue-lane-end">
        {slots !== undefined && (
          <LaneSlots lane={lane} has={slots.laneOf(lane)} />
        )}
        {may && (
          <IconButton
            label={`${lane} menu`}
            icon={<Icon name="dots" />}
            aria-haspopup="menu"
            data-grip={laneGrip(lane)}
            onClick={({ currentTarget }) => onMenu(currentTarget)}
          />
        )}
      </span>
    </div>
  );
}

export const LaneName = (props: {
  /** Its name now; empty for a lane that is new. */
  readonly name: string;
  readonly onSave: (name: string) => Promise<boolean>;
  readonly onDone: (here: boolean, saved?: string) => void;
}) => (
  <div className="ofs-queue-lane">
    <NameField label="Lane name" look="ofs-queue-name" {...props} />
  </div>
);
