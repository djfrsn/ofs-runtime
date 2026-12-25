/** The way to the form of a new loop, in the head of a page or of the list of loops. */
import { ButtonLink } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
import { placeOf } from "../../shell/places.ts";

/** The part of the address that opens the form; a proposal's id begins with `t-` or `p-`. */
export const NEW_LOOP = "new";

export const NewLoopLink = ({
  factory,
  size,
}: {
  readonly factory: string;
  readonly size?: "small";
}) => (
  <ButtonLink
    {...(size !== undefined && { size })}
    to={{ kind: "inside", path: placeOf(factory, "improvement", NEW_LOOP) }}
    icon={<Icon name="add" />}
    text="New loop"
  />
);
