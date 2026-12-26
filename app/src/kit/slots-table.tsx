/** Factories with how many tasks run in each, their number of slots, and what both come to. */
import { numberText } from "./format.ts";
import { StatusPill } from "./pill.tsx";
import { SlotStepper } from "./slot-stepper.tsx";
import "./slots.css";

export interface SlotsRow {
  readonly id: string;
  readonly name: string;
  /** A quiet word under the name. */
  readonly note?: string | undefined;
  readonly running: number;
  readonly slots: number;
  /** The fewest it can have. */
  readonly least: number;
}

export const SlotsTable = (props: {
  readonly rows: readonly SlotsRow[];
  /** Those whose numbers cannot be read: the total is without them. */
  readonly unreadable?:
    | readonly { readonly id: string; readonly name: string }[]
    | undefined;
  readonly total: { readonly running: number; readonly slots: number };
  /** Why none of the numbers can be changed. */
  readonly off?: string | undefined;
  readonly onChange: (row: SlotsRow, slots: number) => void;
}) => (
  <div className="ofs-slots-frame">
    <table className="ofs-slots-table">
      <thead>
        <tr>
          <th scope="col">Factory</th>
          <th scope="col">Running</th>
          <th scope="col">
            <span className="ofs-slots-sum">Slots</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => (
          <tr key={row.id}>
            <th scope="row">
              {row.name}
              {row.note !== undefined && (
                <span className="ofs-slots-note">{row.note}</span>
              )}
            </th>
            <td>{numberText(row.running)}</td>
            <td>
              <SlotStepper
                of={`for ${row.name}`}
                value={row.slots}
                least={row.least}
                off={props.off}
                onChange={(slots) => props.onChange(row, slots)}
              />
            </td>
          </tr>
        ))}
        {props.unreadable?.map(({ id, name }) => (
          <tr key={id}>
            <th scope="row">{name}</th>
            <td colSpan={2}>
              <StatusPill state="fail" word="Cannot be read" />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td>{numberText(props.total.running)}</td>
          <td>
            <span className="ofs-slots-sum">
              {numberText(props.total.slots)}
            </span>
          </td>
        </tr>
      </tfoot>
    </table>
  </div>
);
