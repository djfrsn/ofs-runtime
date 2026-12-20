/**
 * The identity the one `gh` command of a posting acts as (`x-ofs.postReview.as`, docs/review.md).
 *
 * The token is made exactly as a delivery makes one (`src/identity/`), with the least permissions
 * this step needs — pull requests: write, and nothing else — and for the one repository the task
 * works in. It reaches that one `gh` process and nothing else, and appears in no event, no log and
 * no error text.
 */
import { DEFAULT_IDENTITY, type TokenPermissions } from "../identity/config.js";
import {
  IdentityError,
  type ActingIdentity,
  type Identities,
  type IdentityScope,
} from "../identity/tokens.js";
import { parseCheckoutKey } from "../registry/remote.js";
import type { PostStep } from "./post-send.js";

/**
 * What a posting asks an App identity for. A delivery also reads contents to build the
 * description; a posting reads nothing and writes one review, so it asks for one permission.
 */
const POST_REVIEW_PERMISSIONS: TokenPermissions = {
  pull_requests: "write",
};

/** An identity error as a posting's problem: the cause says whether the name or its source failed. */
function identityProblem(error: unknown): PostStep<never> {
  if (error instanceof IdentityError) {
    return {
      problem: {
        cause:
          error.kind === "unknown" ? "unknown-identity" : "identity-failed",
        reason: error.message,
      },
    };
  }
  throw error;
}

/**
 * The identity the posting acts as. A name of `default`, or none, sets nothing: `gh` uses this
 * machine's own sign-in, exactly as it always has.
 */
export async function postIdentity(input: {
  as?: string | undefined;
  identities?: Identities | undefined;
  /** `owner/name` of the repository, as the task's log records it. */
  repository: string;
  /** Host of the remote, when the log knows it. */
  host?: string | undefined;
}): Promise<PostStep<ActingIdentity>> {
  const { as, identities, repository } = input;
  if (as === undefined || as === DEFAULT_IDENTITY)
    return { name: DEFAULT_IDENTITY, env: {}, secrets: [] };
  if (identities === undefined) {
    return {
      problem: {
        cause: "unknown-identity",
        reason: `the review stage posts as the identity ${as}, and this runtime was built without this machine's identities`,
      },
    };
  }
  const key = parseCheckoutKey(repository);
  if (key === undefined) {
    return {
      problem: {
        cause: "identity-failed",
        reason: `the identity ${as} cannot be used: the task's log names its repository as ${repository}, and the runtime cannot tell which repository a token would be limited to`,
      },
    };
  }
  const scope: IdentityScope = {
    repository: key.name,
    permissions: POST_REVIEW_PERMISSIONS,
  };
  if (input.host !== undefined) scope.host = input.host;
  try {
    return await identities.acting(as, scope);
  } catch (error) {
    return identityProblem(error);
  }
}
