import type { TeamErrorCode } from "@chef/protocol/team";

const statuses: Record<TeamErrorCode, number> = {
  "invalid-request": 400,
  "not-found": 404,
  unauthorized: 401,
  forbidden: 403,
  "rate-limited": 429,
  "setup-code-invalid": 403,
  "invite-unknown": 403,
  "invalid-credentials": 401,
  "email-taken": 409,
  "last-admin": 409,
  "self-removal": 409,
  "member-unknown": 404,
  "github-unavailable": 409,
  "github-cancelled": 409,
  "github-failed": 502,
  "github-email": 403,
  "github-unknown": 403,
  "github-taken": 409,
  "password-required": 409,
  internal: 500,
};

const messages: Record<TeamErrorCode, string> = {
  "invalid-request": "The team host couldn't read this request. Check the fields and try again.",
  "not-found": "The team host doesn't know this address.",
  unauthorized: "Sign in to the team again.",
  forbidden: "Only an admin of the team can do this.",
  "rate-limited": "Too many attempts. Wait a minute, then try again.",
  "setup-code-invalid":
    "This setup code isn't right, or was already used. Run chef-team setup-code on the team host for a new one.",
  "invite-unknown":
    "This invite was used, revoked or has expired. Ask an admin of the team for a new one.",
  "invalid-credentials": "The email or password isn't right.",
  "email-taken": "A member of the team already uses this email.",
  "last-admin": "The team needs at least one admin. Make someone else an admin first.",
  "self-removal": "You can't remove yourself. Ask another admin.",
  "member-unknown": "This person is no longer in the team.",
  "github-unavailable": "This team host doesn't offer GitHub sign-in.",
  "github-cancelled": "GitHub sign-in was cancelled.",
  "github-failed": "GitHub sign-in didn't finish. Try again.",
  "github-email":
    "None of this GitHub account's verified emails is the invited one. Use another account, or join with a password.",
  "github-unknown":
    "No member of this team signs in with this GitHub account. Join with an invite, or sign in with your password and connect GitHub.",
  "github-taken": "Another member of the team already uses this GitHub account.",
  "password-required": "You sign in with GitHub only, so it can't be disconnected.",
  internal: "The team host failed. Try again, or ask the person who runs it to read its log.",
};

export class TeamError extends Error {
  override readonly name = "TeamError";
  readonly status: number;

  constructor(readonly code: TeamErrorCode) {
    super(messages[code]);
    this.status = statuses[code];
  }
}
