import type { JsonObject } from '../../model/types.js';
import type { FactoryTree } from '../loader.js';

export interface RuleContext {
  tree: FactoryTree;
  /** factory.yaml data, present only when the file parsed and is schema-valid. */
  factory?: JsonObject;
  /** True when factory.yaml declares a `blueprint` key (whatever its validity). */
  hasBlueprint: boolean;
  /** A parsed document passed schema validation; rules skip invalid documents to avoid cascades. */
  isValid(file: string): boolean;
}
