/**
 * The shared-component seam (§4.1). Milestone M1 resolves no shared components, so every
 * authored reference is reported as unresolved ("A runtime MUST report an error if it
 * cannot resolve an authored reference, not silently omit the component.").
 * M2 replaces `findUnresolvedReferences` with a real resolver.
 */
import type { Diagnostic, LoadedFactory } from '../model/types.js';
import { walkRawStages } from '../load/blueprint-walk.js';
import { diag } from '../load/codes.js';
import { isObject, isString } from '../load/json.js';

/** `warp/<roster>/<name>@<selector>`, as in common.schema.json#/$defs/sharedWorkerRef. */
const SHARED_WORKER_REF = /^warp\/[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*@[^@\s][^@\r\n]*$/;

export function isSharedWorkerRef(value: string): boolean {
  return SHARED_WORKER_REF.test(value);
}

export interface SharedReference {
  kind: 'worker-extends' | 'blueprint-extends' | 'stage-extends' | 'shared-worker';
  ref: string;
  file: string;
  pointer: string;
}

/** Every shared-component reference authored in the factory, in a stable order. */
export function findSharedReferences(loaded: LoadedFactory): SharedReference[] {
  const refs: SharedReference[] = [];
  for (const name of Object.keys(loaded.workers).sort()) {
    const worker = loaded.workers[name]!;
    if (isString(worker.data.extends)) refs.push({ kind: 'worker-extends', ref: worker.data.extends, file: worker.file, pointer: '/extends' });
  }
  const file = loaded.factory.file;
  const blueprint = loaded.factory.data.blueprint;
  if (isObject(blueprint)) {
    if (isString(blueprint.extends)) refs.push({ kind: 'blueprint-extends', ref: blueprint.extends, file, pointer: '/blueprint/extends' });
    if (isString(blueprint.worker) && isSharedWorkerRef(blueprint.worker)) refs.push({ kind: 'shared-worker', ref: blueprint.worker, file, pointer: '/blueprint/worker' });
    walkRawStages(blueprint, '/blueprint', ({ stage, pointer }) => {
      if (isString(stage.extends)) refs.push({ kind: 'stage-extends', ref: stage.extends, file, pointer: `${pointer}/extends` });
      if (isString(stage.worker) && isSharedWorkerRef(stage.worker)) refs.push({ kind: 'shared-worker', ref: stage.worker, file, pointer: `${pointer}/worker` });
    });
  }
  return refs;
}

/** M1: one `extends/unresolved` error per shared reference. */
export function findUnresolvedReferences(loaded: LoadedFactory): Diagnostic[] {
  return findSharedReferences(loaded).map((r) =>
    diag('extends/unresolved', `cannot resolve shared component ${JSON.stringify(r.ref)}: this runtime does not resolve shared components yet`, { file: r.file, pointer: r.pointer }),
  );
}
