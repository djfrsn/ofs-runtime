// @module-tag protection
/**
 * The JSON Web Token of an App identity (docs/delivery.md): its header, its claims and its
 * signature, checked against a key pair this test generates at run time. No key is committed.
 */
import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { appJwt, privateKeyOf } from "../../src/identity/jwt.js";

/** A key pair made here and nowhere else: nothing of it is written to the repository. */
function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return { privatePem: privateKey, publicPem: publicKey };
}

const Header = z.object({ alg: z.string(), typ: z.string() });
const Claims = z.object({ iat: z.number(), exp: z.number(), iss: z.string() });

/** One part of the token, read as the schema says it is. */
function part<T>(token: string, index: number, schema: z.ZodType<T>): T {
  const text = token.split(".")[index] ?? "";
  return schema.parse(
    JSON.parse(Buffer.from(text, "base64url").toString("utf8")),
  );
}

const NOW_MS = Date.parse("2026-05-01T12:00:00.000Z");

describe("the JSON Web Token of an App identity", () => {
  it("is RS256 over the App's id, issued in the past and good for ten minutes", () => {
    const { privatePem } = keyPair();
    const token = appJwt({
      appId: 4321,
      key: privateKeyOf(privatePem),
      nowMs: NOW_MS,
    });
    expect(part(token, 0, Header)).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = part(token, 1, Claims);
    const now = Math.floor(NOW_MS / 1000);
    expect(claims.iss).toBe("4321");
    expect(claims.iat).toBe(now - 60);
    expect(claims.exp - claims.iat).toBe(600);
    expect(claims.iat).toBeLessThan(now);
  });

  it("is signed with the key, and does not verify with another one", () => {
    const { privatePem, publicPem } = keyPair();
    const token = appJwt({
      appId: 1,
      key: privateKeyOf(privatePem),
      nowMs: NOW_MS,
    });
    const [header, claims, signature] = token.split(".");
    const signed = `${header}.${claims}`;
    expect(
      createVerify("RSA-SHA256")
        .update(signed)
        .verify(publicPem, Buffer.from(signature ?? "", "base64url")),
    ).toBe(true);
    expect(
      createVerify("RSA-SHA256")
        .update(signed)
        .verify(keyPair().publicPem, Buffer.from(signature ?? "", "base64url")),
    ).toBe(false);
  });

  it("refuses a key file that is not a private key", () => {
    expect(() => privateKeyOf("not a key at all")).toThrow();
  });
});
