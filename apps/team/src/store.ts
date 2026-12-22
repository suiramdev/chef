import { randomUUID } from "node:crypto";

import * as SqliteClient from "@chef/database/sqlite-client";
import {
  type Admission,
  Invite,
  Member,
  type MemberRole,
  Team,
  TeamPublicKey,
} from "@chef/protocol/team";
import { Cause, Effect, Exit, ManagedRuntime, Schema } from "effect";
import { SqlClient, type SqlError } from "effect/sql";

import { TeamError } from "./errors";
import { hashSecret, hashSetupCode } from "./secrets";

const schemaVersion = 1;
const inviteLifetimeMs = 7 * 24 * 60 * 60_000;
const idleSessionMs = 30 * 24 * 60 * 60_000;
const seenIntervalMs = 60_000;

const memberColumns = "id, name, email, role, joined_at AS joinedAt";
const inviteColumns = "id, email, role, created_at AS createdAt, expires_at AS expiresAt";

const StoredTeam = Schema.Struct({ ...Team.fields, publicKey: TeamPublicKey });

const StoredAccount = Schema.Struct({
  ...Member.fields,
  passwordHash: Schema.NullOr(Schema.String),
  githubLogin: Schema.NullOr(Schema.String),
});

const decodeTeams = Schema.decodeUnknownSync(Schema.Array(StoredTeam));
const decodeMembers = Schema.decodeUnknownSync(Schema.Array(Member));
const decodeInvites = Schema.decodeUnknownSync(Schema.Array(Invite));
const decodeAccounts = Schema.decodeUnknownSync(Schema.Array(StoredAccount));

export type StoredTeam = typeof StoredTeam.Type;

export type Account = {
  readonly member: Member;
  readonly passwordHash: string | null;
  readonly githubLogin: string | null;
};

export type GitHubIdentity = { readonly id: number; readonly login: string };

export type NewMember = {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string | null;
  readonly github: GitHubIdentity | null;
};

export type SessionRecord = { readonly id: string; readonly account: Account };

function accountOf(rows: ReadonlyArray<unknown>): Account | null {
  const [row] = decodeAccounts(rows);

  if (!row) return null;
  const { passwordHash, githubLogin, ...member } = row;

  return { member, passwordHash, githubLogin };
}

const createTables = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [stored] = yield* sql<{ user_version: number }>`PRAGMA user_version`;

  if ((stored?.user_version ?? 0) > schemaVersion)
    return yield* Effect.fail(
      new Error("This team was saved by a newer version of chef-team. Update chef-team."),
    );

  yield* sql`CREATE TABLE IF NOT EXISTS team (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    public_key TEXT NOT NULL,
    setup_code_hash TEXT
  )`;

  yield* sql`CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    password_hash TEXT,
    github_id INTEGER,
    github_login TEXT,
    joined_at TEXT NOT NULL,
    CHECK (password_hash IS NOT NULL OR github_id IS NOT NULL)
  )`;

  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members (lower(email))`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS members_github ON members (github_id)`;

  yield* sql`CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    secret_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`;

  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS invites_email ON invites (lower(email))`;

  yield* sql`CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    device_name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  )`;

  yield* sql`PRAGMA user_version = ${sql.literal(String(schemaVersion))}`;
});

const hasMembers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return (yield* sql`SELECT 1 FROM members LIMIT 1`).length > 0;
});

const inviteByHash = (secretHash: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql`SELECT ${sql.literal(inviteColumns)} FROM invites
      WHERE secret_hash = ${secretHash} AND expires_at > ${new Date().toISOString()}`;

    return decodeInvites(rows)[0] ?? null;
  });

const adminToChange = (memberId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [member] = decodeMembers(
      yield* sql`SELECT ${sql.literal(memberColumns)} FROM members WHERE id = ${memberId}`,
    );

    if (!member) return yield* Effect.fail(new TeamError("member-unknown"));

    const others = yield* sql`SELECT 1 FROM members
      WHERE role = 'admin' AND id != ${memberId} LIMIT 1`;

    return { member, onlyAdmin: member.role === "admin" && others.length === 0 };
  });

const admitted = (admission: Admission, email: string | null) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    if (admission.type === "setup") {
      const rows = yield* sql`SELECT 1 FROM team
        WHERE setup_code_hash = ${hashSetupCode(admission.setupCode)}`;

      if (rows.length === 0 || (yield* hasMembers))
        return yield* Effect.fail(new TeamError("setup-code-invalid"));

      return { role: "admin" as const, inviteId: null };
    }

    const invite = yield* inviteByHash(hashSecret(admission.secret));

    if (!invite || (email !== null && invite.email.toLowerCase() !== email.toLowerCase()))
      return yield* Effect.fail(new TeamError("invite-unknown"));

    return { role: invite.role, inviteId: invite.id };
  });

export async function openStore(filename: string) {
  const runtime = ManagedRuntime.make(SqliteClient.layer(filename));

  const run = <A>(
    effect: Effect.Effect<A, SqlError.SqlError | TeamError | Error, SqlClient.SqlClient>,
  ): Promise<A> =>
    runtime.runPromiseExit(effect).then(
      Exit.match({
        onSuccess: (value) => value,
        onFailure: (cause) => Promise.reject(Cause.squash(cause)),
      }),
    );

  const transaction = <A>(
    effect: Effect.Effect<A, SqlError.SqlError | TeamError | Error, SqlClient.SqlClient>,
  ): Promise<A> =>
    run(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;

        return yield* sql.withTransaction(effect);
      }),
    );

  await run(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA foreign_keys = ON`;
      yield* sql`PRAGMA busy_timeout = 5000`;
    }),
  );

  await transaction(createTables);

  return {
    close: () => runtime.dispose(),
    team: () =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT id, name, public_key AS publicKey FROM team`;

          return decodeTeams(rows)[0] ?? null;
        }),
      ),
    createTeam: (publicKey: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const team: StoredTeam = { id: randomUUID(), name: "New team", publicKey };

          yield* sql`INSERT INTO team (singleton, id, name, public_key)
            VALUES (1, ${team.id}, ${team.name}, ${publicKey})`;

          return team;
        }),
      ),
    hasMembers: () => run(hasMembers),
    replaceSetupCode: (code: string) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (yield* hasMembers) return false;
          yield* sql`UPDATE team SET setup_code_hash = ${hashSetupCode(code)}`;

          return true;
        }),
      ),
    checkAdmission: (admission: Admission, email: string | null) => run(admitted(admission, email)),
    invite: (secret: string) => run(inviteByHash(hashSecret(secret))),
    join: (input: NewMember, admission: Admission) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const { role, inviteId } = yield* admitted(admission, input.email);

          const [taken] = yield* sql`SELECT 1 FROM members
            WHERE lower(email) = lower(${input.email})`;

          if (taken) return yield* Effect.fail(new TeamError("email-taken"));

          if (input.github) {
            const [bound] = yield* sql`SELECT 1 FROM members WHERE github_id = ${input.github.id}`;

            if (bound) return yield* Effect.fail(new TeamError("github-taken"));
          }

          if (admission.type === "setup")
            yield* sql`UPDATE team SET name = ${admission.teamName.trim()}, setup_code_hash = NULL`;
          else yield* sql`DELETE FROM invites WHERE id = ${inviteId}`;

          const member: Member = {
            id: randomUUID(),
            name: input.name.trim(),
            email: input.email,
            role,
            joinedAt: new Date().toISOString(),
          };

          yield* sql`INSERT INTO members
            (id, name, email, role, password_hash, github_id, github_login, joined_at)
            VALUES (${member.id}, ${member.name}, ${member.email}, ${member.role},
              ${input.passwordHash}, ${input.github?.id ?? null}, ${input.github?.login ?? null},
              ${member.joinedAt})`;

          return member;
        }),
      ),
    accountByEmail: (email: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return accountOf(
            yield* sql`SELECT ${sql.literal(memberColumns)}, password_hash AS passwordHash,
              github_login AS githubLogin FROM members WHERE lower(email) = lower(${email.trim()})`,
          );
        }),
      ),
    memberByGitHub: (github: GitHubIdentity) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE members SET github_login = ${github.login}
            WHERE github_id = ${github.id} RETURNING ${sql.literal(memberColumns)}`;

          return decodeMembers(rows)[0] ?? null;
        }),
      ),
    connectGitHub: (memberId: string, github: GitHubIdentity) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [bound] = yield* sql`SELECT 1 FROM members
            WHERE github_id = ${github.id} AND id != ${memberId}`;

          if (bound) return yield* Effect.fail(new TeamError("github-taken"));

          yield* sql`UPDATE members SET github_id = ${github.id}, github_login = ${github.login}
            WHERE id = ${memberId}`;
        }),
      ),
    disconnectGitHub: (memberId: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE members SET github_id = NULL, github_login = NULL
            WHERE id = ${memberId} AND password_hash IS NOT NULL RETURNING id`;

          if (rows.length === 0) return yield* Effect.fail(new TeamError("password-required"));
        }),
      ),
    createSession: (memberId: string, deviceName: string, token: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const now = new Date().toISOString();
          const rows = yield* sql`INSERT INTO sessions
            (id, member_id, device_name, token_hash, created_at, last_seen_at)
            SELECT ${randomUUID()}, id, ${deviceName.trim()}, ${hashSecret(token)}, ${now}, ${now}
            FROM members WHERE id = ${memberId} RETURNING id`;

          if (rows.length === 0) return yield* Effect.fail(new TeamError("member-unknown"));
        }),
      ),
    session: (token: string): Promise<SessionRecord | null> =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const now = Date.now();
          const [session] = yield* sql<{ id: string; memberId: string; lastSeenAt: string }>`
            SELECT id, member_id AS memberId, last_seen_at AS lastSeenAt FROM sessions
            WHERE token_hash = ${hashSecret(token)}
              AND last_seen_at > ${new Date(now - idleSessionMs).toISOString()}`;

          if (!session) return null;

          if (Date.parse(session.lastSeenAt) < now - seenIntervalMs)
            yield* sql`UPDATE sessions SET last_seen_at = ${new Date(now).toISOString()}
              WHERE id = ${session.id}`;

          const account = accountOf(
            yield* sql`SELECT ${sql.literal(memberColumns)}, password_hash AS passwordHash,
              github_login AS githubLogin FROM members WHERE id = ${session.memberId}`,
          );

          return account && { id: session.id, account };
        }),
      ),
    endSession: (sessionId: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM sessions WHERE id = ${sessionId}`;
        }),
      ),
    members: () =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return decodeMembers(
            yield* sql`SELECT ${sql.literal(memberColumns)} FROM members ORDER BY joined_at, id`,
          );
        }),
      ),
    setRole: (memberId: string, role: MemberRole) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const { onlyAdmin } = yield* adminToChange(memberId);

          if (role !== "admin" && onlyAdmin) return yield* Effect.fail(new TeamError("last-admin"));

          yield* sql`UPDATE members SET role = ${role} WHERE id = ${memberId}`;
        }),
      ),
    removeMember: (memberId: string) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const { onlyAdmin } = yield* adminToChange(memberId);

          if (onlyAdmin) return yield* Effect.fail(new TeamError("last-admin"));

          yield* sql`DELETE FROM members WHERE id = ${memberId}`;
        }),
      ),
    invites: () =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return decodeInvites(
            yield* sql`SELECT ${sql.literal(inviteColumns)} FROM invites
              WHERE expires_at > ${new Date().toISOString()} ORDER BY created_at, id`,
          );
        }),
      ),
    createInvite: (email: string, role: MemberRole, secret: string) =>
      transaction(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const now = Date.now();
          const [taken] = yield* sql`SELECT 1 FROM members WHERE lower(email) = lower(${email})`;

          if (taken) return yield* Effect.fail(new TeamError("email-taken"));

          const invite: Invite = {
            id: randomUUID(),
            email,
            role,
            createdAt: new Date(now).toISOString(),
            expiresAt: new Date(now + inviteLifetimeMs).toISOString(),
          };

          yield* sql`DELETE FROM invites WHERE lower(email) = lower(${email})`;
          yield* sql`INSERT INTO invites (id, email, role, secret_hash, created_at, expires_at)
            VALUES (${invite.id}, ${email}, ${role}, ${hashSecret(secret)}, ${invite.createdAt},
              ${invite.expiresAt})`;

          return invite;
        }),
      ),
    revokeInvite: (inviteId: string) =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`DELETE FROM invites WHERE id = ${inviteId} RETURNING id`;

          if (rows.length === 0) return yield* Effect.fail(new TeamError("invite-unknown"));
        }),
      ),
  };
}

export type Store = Awaited<ReturnType<typeof openStore>>;
