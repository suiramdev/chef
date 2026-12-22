import { createPublicKey, type KeyObject, verify } from "node:crypto";

import type { Database } from "@chef/database";
import type { TeamLink } from "@chef/protocol";
import {
  MemberTokenClaims,
  MemberTokenHeader,
  memberTokenPrefix,
  memberTokenSeconds,
} from "@chef/protocol/team";
import { Option, Result, Schema } from "effect";

import type { MemberIdentity } from "./access";
import { RemoteAccessError } from "./devices";
import type { Authentication } from "./gate";

const clockSkewSeconds = 60;

const decodeHeader = Schema.decodeUnknownOption(Schema.fromJsonString(MemberTokenHeader));
const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(MemberTokenClaims));

const text = (part: string): string => Buffer.from(part, "base64url").toString("utf8");

const refused = { kind: "refused", code: "token-refused" } as const;

function teamKey(publicKey: string): KeyObject {
  return createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: publicKey },
    format: "jwk",
  });
}

export function verifyMemberToken(
  token: string,
  team: Pick<TeamLink, "id" | "publicKey">,
  serverId: string,
): Authentication {
  const parts = token.slice(memberTokenPrefix.length).split(".");
  const [header = "", payload = "", signature = ""] = parts;

  if (
    parts.length !== 3 ||
    Option.isNone(decodeHeader(text(header))) ||
    !verify(
      null,
      Buffer.from(`${header}.${payload}`),
      teamKey(team.publicKey),
      Buffer.from(signature, "base64url"),
    )
  )
    return refused;

  const claims = Option.getOrNull(decodeClaims(text(payload)));
  const now = Date.now() / 1000;

  if (
    !claims ||
    claims.iss !== team.id ||
    claims.aud !== serverId ||
    claims.iat > now + clockSkewSeconds ||
    claims.exp - claims.iat > memberTokenSeconds
  )
    return refused;

  if (claims.exp <= now) return { kind: "refused", code: "token-expired" };

  return {
    kind: "member",
    teamId: claims.iss,
    memberId: claims.sub,
    expiresAt: claims.exp * 1000,
  };
}

export class TeamLinks {
  constructor(
    private readonly store: Pick<Database, "teamLink" | "setTeamLink" | "machine">,
    private readonly unlinked: () => void,
  ) {}

  current(): Promise<TeamLink | null> {
    return this.store.teamLink();
  }

  async link(team: Omit<TeamLink, "linkedAt">): Promise<TeamLink> {
    const current = await this.store.teamLink();

    if (current && (current.id !== team.id || current.publicKey !== team.publicKey))
      throw new RemoteAccessError(
        `This server is linked to ${current.name}. Unlink it first.`,
        "team-already-linked",
      );

    if (Result.isFailure(Result.try(() => teamKey(team.publicKey))))
      throw new RemoteAccessError("The team's key isn't valid.", "token-refused");

    const link: TeamLink = {
      ...team,
      linkedAt: current?.linkedAt ?? new Date().toISOString(),
    };

    await this.store.setTeamLink(link);

    return link;
  }

  async unlink(): Promise<void> {
    await this.store.setTeamLink(null);
    this.unlinked();
  }

  async authenticate(token: string): Promise<Authentication> {
    const link = await this.store.teamLink();

    return link ? verifyMemberToken(token, link, (await this.store.machine()).id) : refused;
  }

  async stillValid(identity: MemberIdentity): Promise<boolean> {
    return identity.expiresAt > Date.now() && (await this.store.teamLink())?.id === identity.teamId;
  }
}
