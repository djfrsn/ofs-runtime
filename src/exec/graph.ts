import type {
  EffectiveFactory,
  ExpandedBlueprint,
  Scope,
  Stage,
} from "../model/types.js";

/** Lookups over an expanded blueprint. Stage names are unique across the whole blueprint. */
export class BlueprintIndex {
  readonly root: Scope;
  private readonly scopes = new Map<string, Scope>();
  private readonly stages = new Map<
    string,
    { stage: Stage; scope: Scope; path: string[] }
  >();

  constructor(blueprint: ExpandedBlueprint) {
    this.root = blueprint.root;
    this.walk(blueprint.root, []);
  }

  static of(factory: EffectiveFactory): BlueprintIndex {
    if (!factory.blueprint)
      throw new Error(`factory ${factory.name} has no blueprint`);
    return new BlueprintIndex(factory.blueprint);
  }

  private walk(scope: Scope, wrappers: string[]): void {
    this.scopes.set(scope.name, scope);
    for (const stage of Object.values(scope.stages)) {
      if (this.stages.has(stage.name))
        throw new Error(
          `stage name ${stage.name} is used twice in the blueprint`,
        );
      this.stages.set(stage.name, {
        stage,
        scope,
        path: [...wrappers, stage.name],
      });
      if (stage.kind === "scope")
        this.walk(stage.scope, [...wrappers, stage.name]);
    }
  }

  scope(name: string): Scope {
    const scope = this.scopes.get(name);
    if (!scope) throw new Error(`unknown scope ${name}`);
    return scope;
  }

  /** Every stage of the blueprint, nested ones included. */
  allStages(): Stage[] {
    return [...this.stages.values()].map((entry) => entry.stage);
  }

  hasStage(name: string): boolean {
    return this.stages.has(name);
  }

  stage(name: string): Stage {
    const entry = this.stages.get(name);
    if (!entry) throw new Error(`unknown stage ${name}`);
    return entry.stage;
  }

  /** The stages of the scope `name` is in, `name` among them: those an edge of it can lead to. */
  siblingsOf(name: string): string[] {
    return Object.keys(this.stages.get(name)?.scope.stages ?? {});
  }

  /** Wrapper stages from the root down to `name`, then `name` itself. */
  pathTo(name: string): string[] {
    const entry = this.stages.get(name);
    if (!entry) throw new Error(`unknown stage ${name}`);
    return entry.path;
  }
}
