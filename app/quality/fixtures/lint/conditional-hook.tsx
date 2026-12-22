import { useState } from "react";

export function ConditionalHook(props: { readonly on: boolean }) {
  if (props.on) {
    const [count] = useState(0);
    return <p>{count}</p>;
  }
  return <p>off</p>;
}
