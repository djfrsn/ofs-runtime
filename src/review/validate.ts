/**
 * Factory-file rules of the review policy, checked on the expanded factory (so shared workers
 * and imported stages are covered). Machine-dependent rules (is the role mapped?) are in
 * `machine.ts`. The risk rules' shape is checked by `schemas/x-ofs.schema.json`.
 */
import { diag } from '../load/codes.js';
import { isObject, pointer } from '../load/json.js';
import { validateXOfsShape } from '../load/schemas.js';
import type { Diagnostic, EffectiveFactory, EffectiveWorker, Scope } from '../model/types.js';
import { ROLE_NAME, workerRole } from './roles.js';
import { rawReview } from './settings.js';

const F = 'factory.yaml';

function workerLocation(worker: EffectiveWorker, at: string): { file?: string; pointer?: string } {
  return worker.local ? { file: `workers/${worker.id}/worker.md`, pointer: at } : {};
}

function checkWorker(worker: EffectiveWorker): Diagnostic[] {
  const out: Diagnostic[] = [];
  const x = worker.ext['x-ofs'];
  if (x !== undefined && worker.local) out.push(...validateXOfsShape('worker', x, `workers/${worker.id}/worker.md`, '/x-ofs'));
  const direct = worker.ext['x-role'];
  if (direct !== undefined && (typeof direct !== 'string' || !ROLE_NAME.test(direct))) {
    out.push(diag('x-ofs/invalid-role', `x-role must be a role name (letters, digits, - and _), got ${JSON.stringify(direct)}`, workerLocation(worker, '/x-role')));
  }
  const nested = isObject(x) ? x.role : undefined;
  if (typeof direct === 'string' && typeof nested === 'string' && direct !== nested) {
    out.push(diag('x-ofs/invalid-role', `x-role is ${JSON.stringify(direct)} but x-ofs.role is ${JSON.stringify(nested)}; declare the role once`, workerLocation(worker, '/x-ofs/role')));
  }
  return out;
}

function checkStages(factory: EffectiveFactory, scope: Scope, at: string, out: Diagnostic[]): void {
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, 'stages', stage.name);
    const review = rawReview(stage.ext);
    if (review !== undefined && review !== null && review !== false) {
      const reviewAt = pointer(stageAt, 'x-ofs', 'review');
      if (stage.kind === 'scope') {
        out.push(diag('x-ofs/invalid-review', `stage ${stage.name} is a nested scope; only a leaf stage can be a review stage`, { file: F, pointer: reviewAt }));
      }
      const x = stage.ext['x-ofs'];
      if (isObject(x) && x.outputSchema !== undefined) {
        out.push(diag('x-ofs/invalid-review', `review stage ${stage.name} declares x-ofs.outputSchema; a review stage's outputs follow the fixed review result schema (docs/review.md)`, { file: F, pointer: pointer(stageAt, 'x-ofs', 'outputSchema') }));
      }
      if (isObject(review) && typeof review.author === 'string' && !(review.author in factory.workers)) {
        out.push(diag('x-ofs/invalid-review', `x-ofs.review.author ${JSON.stringify(review.author)} is not a worker of the factory`, { file: F, pointer: pointer(reviewAt, 'author') }));
      }
      const worker = factory.workers[stage.worker];
      if (worker && workerRole(worker) === undefined) {
        out.push(
          diag(
            'x-ofs/review-without-role',
            `review stage ${stage.name} is staffed by worker ${worker.id}, which declares no role; add \`x-role: reviewer\` to its frontmatter and map the role in the machine config`,
            { file: F, pointer: pointer(stageAt, 'worker') },
          ),
        );
      }
    }
    if (stage.kind === 'scope') checkStages(factory, stage.scope, stageAt, out);
  }
}

/** The review rules of an expanded factory. */
export function checkReviewRules(factory: EffectiveFactory): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const worker of Object.values(factory.workers)) out.push(...checkWorker(worker));
  if (factory.blueprint) checkStages(factory, factory.blueprint.root, '/blueprint', out);
  return out;
}
