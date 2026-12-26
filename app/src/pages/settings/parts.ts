/** What every group of the Settings page is given, and what a group is. */
import type { ComponentType } from "react";
import type { PageId } from "../../shell/address.ts";
import type { DoctorData, RegisteredData } from "./reads.ts";

export interface Shown {
  /** The id of the factory the page is of. */
  readonly factory: string;
  /** Its entry in the machine config; none while the config cannot be used. */
  readonly here: RegisteredData | undefined;
  /** Its name, or its id where the config does not give one. */
  readonly name: string;
  readonly doctor: DoctorData;
}

export interface SectionPart {
  /** In the address: `/settings/<group>/<id>`. */
  readonly id: string;
  readonly title: string;
  /** The page of the feature it is of, where it is shown only with that (`shell/experimental.ts`). */
  readonly of?: PageId;
  readonly Body: ComponentType<Shown>;
}

export interface GroupPart {
  /** In the address: `/settings/<id>`. */
  readonly id: string;
  readonly label: string;
  readonly sections: readonly SectionPart[];
}
