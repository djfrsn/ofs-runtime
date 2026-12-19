/**
 * A list of terms and values (`dl`). A term may carry a hint: what the value means, in its
 * tooltip, where the words would crowd the list.
 */
import type { ReactNode } from "react";

export interface KeyValue {
  readonly term: string;
  readonly value: ReactNode;
  readonly hint?: string;
}

export function KeyValueList(props: { readonly items: readonly KeyValue[] }) {
  return (
    <dl
      data-slot="kv"
      className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-lg gap-y-2xs max-md:grid-cols-1"
    >
      {props.items.map((item) => (
        <div key={item.term} className="contents" data-slot="kv-item">
          <dt data-slot="kv-term" title={item.hint} className="text-muted">
            {item.term}
          </dt>
          <dd data-slot="kv-value" className="m-0 min-w-0 break-words">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
