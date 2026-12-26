/** The slots over the lanes: the factory's number, the bar of who has them, and what is kept for other work. */
import { Button } from "../kit/button.tsx";
import { Dialog, DialogClose } from "../kit/overlay.tsx";
import { SlotStepper, slotWords } from "../kit/slot-stepper.tsx";
import { SlotsBar } from "../kit/slots-bar.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import "./queue-slots.css";
import { keptIn, OTHER_WORK } from "./slots-model.ts";
import type { Slots } from "./use-slots.ts";

const RULE =
  "A free slot goes to a lane below its share, and a lane with nothing ready lends its slots";

/** How many slots each kind of other work has, and what that leaves for tasks. */
const Reserve = ({ slots }: { readonly slots: Slots }) => (
  <div className="ofs-commit">
    <ul className="ofs-queue-goes ofs-queue-kept">
      {OTHER_WORK.map(({ id, name }) => (
        <li key={id}>
          <b>{name}</b>
          <SlotStepper
            look="words"
            of={`for ${name}`}
            value={slots.kept[id]}
            least={0}
            most={slots.kept[id] + slots.tasks - 1}
            onChange={(count) => slots.keep(id, count)}
          />
        </li>
      ))}
      <li>
        <b>Tasks</b>
        <span className="ofs-queue-left">{slotWords(slots.tasks)}</span>
      </li>
    </ul>
    {!slots.own && (
      <p>
        Reserving slots gives this factory a number of its own, which it shares
        with no other.
      </p>
    )}
    <span role="status" className="kit-spoken">
      {slots.said}
    </span>
    <div className="ofs-commit-acts">
      <DialogClose>
        <Button look="primary">Done</Button>
      </DialogClose>
    </div>
  </div>
);

function OtherWork({ slots }: { readonly slots: Slots }) {
  const kept = keptIn(slots.kept);
  const words = (
    <>
      <b>Other work</b>
      <span>{kept === 0 ? "Spare only" : `${kept} reserved`}</span>
    </>
  );
  if (!slots.may) return <div className="ofs-queue-other">{words}</div>;
  return (
    <Dialog
      title="Reserve slots"
      trigger={
        <button type="button" className="ofs-queue-other">
          {words}
        </button>
      }
    >
      <Reserve slots={slots} />
    </Dialog>
  );
}

/** Nothing for a server that does not say what slots there are. */
export const SlotsRow = ({ slots }: { readonly slots: Slots | undefined }) => {
  if (slots === undefined) return null;
  const { total, bar, lines, said } = slots;
  return (
    <section className="ofs-queue-slots" aria-label="Slots">
      <h3>
        <Tooltip text={RULE} stays>
          <button type="button">Slots</button>
        </Tooltip>
      </h3>
      <div className="ofs-queue-total">
        <SlotStepper
          of="in this factory"
          value={total.value}
          least={total.least}
          off={total.off}
          onChange={total.set}
        />
      </div>
      <div className="ofs-queue-bar">
        <SlotsBar lanes={bar.lanes} kept={bar.kept} lines={lines} />
      </div>
      <OtherWork slots={slots} />
      <span role="status" className="kit-spoken">
        {said}
      </span>
    </section>
  );
};
