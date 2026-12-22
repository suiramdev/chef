import { UUID } from "@chef/domain";
import { Schema } from "effect";

export const teamProtocolVersion = 1;

export const inviteSecretPrefix = "cin_";
export const teamSessionPrefix = "cts_";
export const memberTokenPrefix = "cmt_";
export const memberTokenSeconds = 15 * 60;
export const teamSecretPattern = /^[A-Za-z0-9_-]{43}$/;

const inviteSecretPattern = /^cin_[A-Za-z0-9_-]{43}$/;

export const TeamName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export const Team = Schema.Struct({ id: UUID, name: TeamName });

export type Team = typeof Team.Type;

export const TeamPublicKey = Schema.String.check(Schema.isPattern(teamSecretPattern));

export const MemberRole = Schema.Literals(["admin", "member"]);

export type MemberRole = typeof MemberRole.Type;

export const MemberEmail = Schema.String.check(
  Schema.isPattern(/^[^\s@]+@[^\s@]+$/),
  Schema.isMaxLength(254),
);

export const MemberName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export const Member = Schema.Struct({
  id: UUID,
  name: MemberName,
  email: MemberEmail,
  role: MemberRole,
  joinedAt: Schema.String,
});

export type Member = typeof Member.Type;

export const Invite = Schema.Struct({
  id: UUID,
  email: MemberEmail,
  role: MemberRole,
  createdAt: Schema.String,
  expiresAt: Schema.String,
});

export type Invite = typeof Invite.Type;

export const SignInMethod = Schema.Union([
  Schema.Struct({ type: Schema.Literal("password") }),
  Schema.Struct({ type: Schema.Literal("github") }),
]);

export type SignInMethod = typeof SignInMethod.Type;

export const TeamHostVersion = Schema.Struct({ teamProtocolVersion: Schema.Int });

export const TeamHostInfo = Schema.Struct({
  teamProtocolVersion: Schema.Int,
  version: Schema.String,
  team: Team,
  publicKey: TeamPublicKey,
  setup: Schema.Boolean,
  signInMethods: Schema.Array(SignInMethod),
});

export type TeamHostInfo = typeof TeamHostInfo.Type;

const NewPassword = Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(1024));
const DeviceName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export const Admission = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("setup"),
    setupCode: Schema.String.check(Schema.isMaxLength(64)),
    teamName: TeamName,
  }),
  Schema.Struct({
    type: Schema.Literal("invite"),
    secret: Schema.String.check(Schema.isMaxLength(128)),
  }),
]);

export type Admission = typeof Admission.Type;

export const SignUpRequest = Schema.Struct({
  admission: Admission,
  name: MemberName,
  email: MemberEmail,
  password: NewPassword,
  deviceName: DeviceName,
});

export type SignUpRequest = typeof SignUpRequest.Type;

export const SignInRequest = Schema.Struct({
  email: Schema.String.check(Schema.isMaxLength(254)),
  password: Schema.String.check(Schema.isMaxLength(1024)),
  deviceName: DeviceName,
});

export type SignInRequest = typeof SignInRequest.Type;

export const TeamSession = Schema.Struct({
  team: Team,
  member: Member,
  hasPassword: Schema.Boolean,
  githubLogin: Schema.NullOr(Schema.String),
});

export type TeamSession = typeof TeamSession.Type;

export const SignedIn = Schema.Struct({ session: TeamSession, token: Schema.String });

export type SignedIn = typeof SignedIn.Type;

export const GitHubIntent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("sign-in") }),
  Schema.Struct({ type: Schema.Literal("connect") }),
  Schema.Struct({ type: Schema.Literal("join"), admission: Admission }),
]);

export type GitHubIntent = typeof GitHubIntent.Type;

export const GitHubAttemptRequest = Schema.Struct({
  intent: GitHubIntent,
  challenge: Schema.String.check(Schema.isPattern(teamSecretPattern)),
  returnPort: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 })),
  deviceName: DeviceName,
});

export type GitHubAttemptRequest = typeof GitHubAttemptRequest.Type;

export const GitHubAttempt = Schema.Struct({ url: Schema.String });

export const GitHubFinishRequest = Schema.Struct({
  code: Schema.String.check(Schema.isPattern(teamSecretPattern)),
  verifier: Schema.String.check(Schema.isPattern(teamSecretPattern)),
});

export const GitHubFinished = Schema.Union([
  Schema.Struct({ type: Schema.Literal("signed-in"), ...SignedIn.fields }),
  Schema.Struct({ type: Schema.Literal("connected"), session: TeamSession }),
]);

export type GitHubFinished = typeof GitHubFinished.Type;

export const MemberList = Schema.Struct({ members: Schema.Array(Member) });
export const InviteList = Schema.Struct({ invites: Schema.Array(Invite) });
export const InviteRequest = Schema.Struct({ email: MemberEmail, role: MemberRole });
export const InviteCreated = Schema.Struct({ invite: Invite, secret: Schema.String });
export const InviteDetails = Schema.Struct({ invite: Invite });
export const MemberRoleRequest = Schema.Struct({ role: MemberRole });
export const MemberTokenRequest = Schema.Struct({ audience: UUID });
export const MemberToken = Schema.Struct({ token: Schema.String, expiresAt: Schema.String });

export const MemberTokenHeader = Schema.Struct({
  alg: Schema.Literal("EdDSA"),
  typ: Schema.Literal("chef-member+jwt"),
});

export const MemberTokenClaims = Schema.Struct({
  iss: UUID,
  aud: UUID,
  sub: UUID,
  name: MemberName,
  iat: Schema.Int,
  exp: Schema.Int,
});

export type MemberTokenClaims = typeof MemberTokenClaims.Type;

export const TeamErrorCode = Schema.Literals([
  "invalid-request",
  "not-found",
  "unauthorized",
  "forbidden",
  "rate-limited",
  "setup-code-invalid",
  "invite-unknown",
  "invalid-credentials",
  "email-taken",
  "last-admin",
  "self-removal",
  "member-unknown",
  "github-unavailable",
  "github-cancelled",
  "github-failed",
  "github-email",
  "github-unknown",
  "github-taken",
  "password-required",
  "internal",
]);

export type TeamErrorCode = typeof TeamErrorCode.Type;

export const TeamFailure = Schema.Struct({ error: TeamErrorCode, message: Schema.String });

export const githubReturnPath = "/team/github";

export function inviteLink(host: string, secret: string): string {
  return `chef://team?host=${encodeURIComponent(host)}#${encodeURIComponent(secret)}`;
}

export function parseInviteLink(link: string): { host: string; secret: string } | null {
  const [, query = "", fragment = ""] = /^chef:\/\/team\?([^#]*)#(.+)$/.exec(link.trim()) ?? [];
  const host = new URLSearchParams(query).get("host");
  const secret = fragment.trim();

  return host && inviteSecretPattern.test(secret) ? { host, secret } : null;
}
