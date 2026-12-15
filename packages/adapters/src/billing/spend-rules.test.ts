import { describe, expect, it } from "vitest";
import { serializeModelSecret } from "../models/model-secret.js";
import type { SpendDeps } from "./spend-rules.js";
import { readSpendRules } from "./spend-rules.js";

const signedInAt = new Date("2026-05-01T00:00:00Z");
const oauth = serializeModelSecret({
  kind: "oauth",
  credential: { type: "oauth", access: "access", refresh: "refresh", expires: 0 },
});
const apiKey = serializeModelSecret({ kind: "api_key", key: "sk-test" });

function deps(credentials: { provider: string; secret: string }[]): SpendDeps {
  const prisma = {
    usageRecord: {
      groupBy: async ({ by }: { by: string[] }) =>
        by[0] === "provider" ? [{ provider: "xai" }, { provider: "anthropic" }] : [],
    },
    userModelCredential: {
      findMany: async () =>
        credentials.map((credential) => ({
          provider: credential.provider,
          secretId: credential.secret,
          updatedAt: signedInAt,
        })),
    },
    secret: {
      findFirst: async ({ where }: { where: { id: string } }) => ({ ciphertext: where.id }),
    },
  };
  return {
    prisma: prisma as unknown as SpendDeps["prisma"],
    secrets: { load: async (ciphertext: string) => ciphertext },
  };
}

describe("readSpendRules", () => {
  it("puts untagged calls on a subscription only where no key could have paid for them", async () => {
    const rules = await readSpendRules(
      deps([
        { provider: "xai", secret: oauth },
        { provider: "anthropic", secret: apiKey },
        { provider: "anthropic", secret: oauth },
      ]),
      { userId: "user-1", spaceId: "space-1" },
    );

    expect(rules).toEqual({
      subscriptionSince: [{ provider: "xai", since: signedInAt }],
      endpointRates: [],
    });
  });
});
