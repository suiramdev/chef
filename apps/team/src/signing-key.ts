import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  sign,
} from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  type Member,
  MemberTokenClaims,
  MemberTokenHeader,
  memberTokenPrefix,
  memberTokenSeconds,
  TeamPublicKey,
} from "@chef/protocol/team";
import { Schema } from "effect";

export class SigningKeyError extends Error {
  override readonly name = "SigningKeyError";
}

const decodePublicJwk = Schema.decodeUnknownSync(Schema.Struct({ x: TeamPublicKey }));
const encodeHeader = Schema.encodeSync(Schema.fromJsonString(MemberTokenHeader));
const encodeClaims = Schema.encodeSync(Schema.fromJsonString(MemberTokenClaims));

const base64url = (value: string): string => Buffer.from(value, "utf8").toString("base64url");

const publicPart = (key: KeyObject): string =>
  decodePublicJwk(createPublicKey(key).export({ format: "jwk" })).x;

export class SigningKey {
  private constructor(
    private readonly key: KeyObject,
    readonly publicKey: string,
  ) {}

  static async open(dataDir: string, knownPublicKey: string | null): Promise<SigningKey> {
    const file = join(dataDir, "signing-key.pem");
    const stored = await readFile(file, "utf8").catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return null;
      throw cause;
    });

    if (stored === null && knownPublicKey !== null)
      throw new SigningKeyError(
        `${file} is missing. Restore it from a backup: servers linked to this team only accept tokens signed with it.`,
      );

    const key = stored === null ? await createKey(file) : createPrivateKey(stored);
    const publicKey = publicPart(key);

    if (knownPublicKey !== null && publicKey !== knownPublicKey)
      throw new SigningKeyError(
        `${file} isn't this team's key. Restore the original from a backup: servers linked to this team only accept tokens signed with it.`,
      );

    return new SigningKey(key, publicKey);
  }

  memberToken(teamId: string, member: Member, audience: string) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + memberTokenSeconds;
    const signed = [
      encodeHeader({ alg: "EdDSA", typ: "chef-member+jwt" }),
      encodeClaims({ iss: teamId, aud: audience, sub: member.id, name: member.name, iat, exp }),
    ]
      .map(base64url)
      .join(".");

    const signature = sign(null, Buffer.from(signed), this.key).toString("base64url");

    return {
      token: `${memberTokenPrefix}${signed}.${signature}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }
}

async function createKey(file: string): Promise<KeyObject> {
  const { privateKey } = generateKeyPairSync("ed25519");

  await writeFile(file, privateKey.export({ type: "pkcs8", format: "pem" }), {
    mode: 0o600,
    flag: "wx",
  });

  return privateKey;
}
