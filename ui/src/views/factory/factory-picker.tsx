/**
 * The factory picker above the diagram: every registered factory, the shown one chosen. Choosing
 * another moves to its map. The kit has no select field yet; this one is built like the kit's
 * controls (tokens only, a `data-slot` on each part, a real `label`).
 */
import type { FactoryRefView } from "../../../../src/ui/web/api-types.ts";

export function FactoryPicker(props: {
  readonly factories: readonly FactoryRefView[];
  readonly current: string;
}) {
  return (
    <label
      htmlFor="map-factory"
      data-slot="field"
      className="inline-flex flex-col gap-3xs"
    >
      <span data-slot="field-label" className="text-sm text-muted">
        Factory
      </span>
      <select
        id="map-factory"
        data-slot="select"
        value={props.current}
        onChange={(event) => {
          window.location.hash = `#/factory/${encodeURIComponent(event.currentTarget.value)}`;
        }}
        className="focus-ring min-w-40 cursor-pointer rounded-button frame-button border-line-strong bg-button p-button text-base text-ink"
      >
        {props.factories.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
    </label>
  );
}
