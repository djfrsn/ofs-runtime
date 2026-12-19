import { RequestError } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import { isAuthError, isAuthText } from "../../src/harness/acp-client.js";

describe("sign-in detection", () => {
  it("recognises the ACP auth_required error and the CLI sentinel", () => {
    expect(isAuthError(RequestError.authRequired())).toBe(true);
    expect(isAuthError(new Error("Not logged in · Please run /login"))).toBe(
      true,
    );
    expect(isAuthText("Not logged in · Please run /login")).toBe(true);
  });

  it("does not mistake ordinary answers for a sign-in problem", () => {
    expect(
      isAuthText(
        "The endpoint returns 401 Unauthorized, so the gate should open.",
      ),
    ).toBe(false);
    expect(
      isAuthText(
        '```ofs-result\n{ "open": false, "reason": "authentication failed in the logs" }\n```',
      ),
    ).toBe(false);
    expect(isAuthError(new Error("fetch failed: 401 Unauthorized"))).toBe(
      false,
    );
    expect(
      isAuthError(
        RequestError.internalError(
          undefined,
          "invalid api key in test fixture",
        ),
      ),
    ).toBe(false);
  });
});
