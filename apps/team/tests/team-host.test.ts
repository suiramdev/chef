/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify as verifySignature,
} from "node:crypto";
import { once } from "node:events";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  GitHubAttempt,
  type GitHubAttemptRequest,
  type GitHubFinishRequest,
  type GitHubIntent,
  type InviteRequest,
  type MemberRole,
  type MemberRoleRequest,
  type MemberTokenRequest,
  type SignInRequest,
  type SignUpRequest,
  GitHubFinished,
  InviteCreated,
  InviteDetails,
  InviteList,
  MemberList,
  MemberToken,
  MemberTokenClaims,
  SignedIn,
  TeamFailure,
  TeamHostInfo,
  TeamSession,
} from "@chef/protocol/team";
import { Schema } from "effect";

import { startFakeGitHub, type FakeGitHub, type FakeGitHubAccount } from "./fake-github";

const entry = resolve(import.meta.dir, "../dist/index.js");
const node = process.env.CHEF_NODE_EXECUTABLE ?? "node";
const password = "a long enough password";
const cleanup: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const release of cleanup.splice(0).toReversed()) await release();
});

async function freePort(): Promise<number> {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }))(server.address());

  server.close();
  await once(server, "close");

  return port;
}

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "chef-team-"));

  cleanup.push(() => rmSync(directory, { recursive: true, force: true }));

  return directory;
}

type Running = {
  readonly url: string;
  readonly dataDir: string;
  readonly output: () => string;
  readonly setupCode: () => string;
  readonly stop: () => Promise<void>;
};

async function startTeam(
  options: { dataDir?: string; port?: number; environment?: Record<string, string> } = {},
): Promise<Running> {
  const dataDir = options.dataDir ?? join(temporaryDirectory(), "team");
  const port = options.port ?? (await freePort());
  const url = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(
    node,
    [entry, "serve", "--data-dir", dataDir, "--listen", `127.0.0.1:${port}`, "--url", url],
    {
      env: { PATH: process.env.PATH, HOME: dataDir, ...options.environment },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let output = "";
  const ready = Promise.withResolvers<void>();
  const collect = (chunk: Buffer) => {
    output += chunk.toString();

    if (output.includes("team_host_ready")) ready.resolve();
  };

  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  child.once("exit", () => ready.reject(new Error(output)));

  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");

    child.kill("SIGTERM");

    expect((await exited)[0]).toBe(0);
  };

  cleanup.push(stop);
  await ready.promise;

  return {
    url,
    dataDir,
    stop,
    output: () => output,
    setupCode: () => {
      const code = /Setup code: (\S+)/.exec(output)?.[1];

      if (!code) throw new Error(`No setup code in ${output}`);

      return code;
    },
  };
}

type Body =
  | typeof SignUpRequest.Encoded
  | typeof SignInRequest.Encoded
  | typeof InviteRequest.Encoded
  | typeof MemberRoleRequest.Encoded
  | typeof MemberTokenRequest.Encoded
  | typeof GitHubAttemptRequest.Encoded
  | typeof GitHubFinishRequest.Encoded;

type Call = { readonly token?: string; readonly body?: Body; readonly address?: string };

function call(team: Running, method: string, path: string, { token, body, address }: Call = {}) {
  const headers = new Headers();

  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (address) headers.set("X-Forwarded-For", address);

  return fetch(`${team.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
}

async function read<S extends Schema.Decoder<unknown>>(
  schema: S,
  response: Promise<Response>,
): Promise<S["Type"]> {
  const answered = await response;
  const body: unknown = await answered.json();

  if (!answered.ok) throw new Error(JSON.stringify(body));

  return Schema.decodeUnknownSync(schema)(body);
}

async function refusal(response: Promise<Response>): Promise<string> {
  const answered = await response;
  const body = Schema.decodeUnknownSync(TeamFailure)(await answered.json());

  expect(answered.ok).toBe(false);

  return body.error;
}

const setUp = (team: Running, email = "ada@example.com") =>
  read(
    SignedIn,
    call(team, "POST", "/v1/sign-up", {
      body: {
        admission: { type: "setup", setupCode: team.setupCode(), teamName: "Kitchen" },
        name: "Ada",
        email,
        password,
        deviceName: "Laptop",
      },
    }),
  );

const invite = (team: Running, token: string, email: string, role: MemberRole = "member") =>
  read(InviteCreated, call(team, "POST", "/v1/invites", { token, body: { email, role } }));

const signUpWith = (team: Running, secret: string, email: string, name = "Grace") =>
  call(team, "POST", "/v1/sign-up", {
    body: { admission: { type: "invite", secret }, name, email, password, deviceName: "Phone" },
  });

const signIn = (team: Running, email: string, secret = password, address?: string) =>
  call(team, "POST", "/v1/sign-in", {
    address,
    body: { email, password: secret, deviceName: "Laptop" },
  });

const github = (
  id: number,
  login: string,
  ...emails: ReadonlyArray<string>
): FakeGitHubAccount => ({
  id,
  login,
  name: null,
  emails: emails.map((email, index) => ({ email, primary: index === 0, verified: true })),
});

async function throughGitHub(
  team: Running,
  intent: GitHubIntent,
  { token, verifier }: { token?: string; verifier?: string } = {},
) {
  const kept = randomBytes(32).toString("base64url");
  const { url } = await read(
    GitHubAttempt,
    call(team, "POST", "/v1/github/attempts", {
      token,
      body: {
        intent,
        challenge: createHash("sha256").update(kept).digest("base64url"),
        returnPort: 45_678,
        deviceName: "Laptop",
      },
    }),
  );

  const authorized = await fetch(url, { redirect: "manual" });
  const returned = await fetch(authorized.headers.get("location") ?? "", { redirect: "manual" });
  const location = new URL(returned.headers.get("location") ?? "");

  expect(location.origin).toBe("http://127.0.0.1:45678");

  const code = location.searchParams.get("code");

  return code === null
    ? { error: location.searchParams.get("error") }
    : {
        finish: () =>
          call(team, "POST", "/v1/github/finish", { body: { code, verifier: verifier ?? kept } }),
      };
}

async function finished(attempt: Awaited<ReturnType<typeof throughGitHub>>) {
  if (!attempt.finish) throw new Error(`GitHub returned ${attempt.error}`);

  return read(GitHubFinished, attempt.finish());
}

async function refusedGitHub(attempt: Awaited<ReturnType<typeof throughGitHub>>) {
  if (!attempt.finish) return attempt.error;

  return refusal(attempt.finish());
}

async function teamWithGitHub(): Promise<{ team: Running; fake: FakeGitHub }> {
  const fake = await startFakeGitHub();

  cleanup.push(fake.close);

  return { fake, team: await startTeam({ environment: fake.environment }) };
}

function claimsOf(token: string, publicKey: string): MemberTokenClaims {
  const [header = "", payload = "", signature = ""] = token.replace(/^cmt_/, "").split(".");

  expect(
    verifySignature(
      null,
      Buffer.from(`${header}.${payload}`),
      createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey }, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    ),
  ).toBe(true);

  return Schema.decodeUnknownSync(Schema.fromJsonString(MemberTokenClaims))(
    Buffer.from(payload, "base64url").toString(),
  );
}

test("the setup code makes the first person admin once, and a new code replaces the last", async () => {
  const team = await startTeam();
  const before = await read(TeamHostInfo, call(team, "GET", "/v1/team"));

  expect(before.setup).toBe(true);
  expect(before.signInMethods).toEqual([{ type: "password" }]);

  const replaced = team.setupCode();
  const printed = spawnSync(node, [entry, "setup-code", "--data-dir", team.dataDir], {
    encoding: "utf8",
  });

  const setup = (setupCode: string, email: string) =>
    call(team, "POST", "/v1/sign-up", {
      body: {
        admission: { type: "setup", setupCode, teamName: "Kitchen" },
        name: "Ada",
        email,
        password,
        deviceName: "Laptop",
      },
    });

  expect(await refusal(setup(replaced, "ada@example.com"))).toBe("setup-code-invalid");

  const code = printed.stdout.trim();
  const raced = await Promise.all([
    setup(code.toLowerCase().replaceAll("-", " "), "ada@example.com"),
    setup(code, "eve@example.com"),
  ]);

  expect(raced.map((response) => response.status).toSorted()).toEqual([200, 403]);

  const after = await read(TeamHostInfo, call(team, "GET", "/v1/team"));

  expect(after).toMatchObject({ setup: false, team: { name: "Kitchen" } });
  expect(after.publicKey).toBe(before.publicKey);
  expect(await refusal(setup(code, "eve@example.com"))).toBe("setup-code-invalid");
  expect(spawnSync(node, [entry, "setup-code", "--data-dir", team.dataDir]).status).toBe(1);
});

test("an invite admits its email once, with its role, until it is revoked, replaced or expired", async () => {
  const team = await startTeam();
  const admin = await setUp(team);
  const first = await invite(team, admin.token, "grace@example.com");

  expect(Date.parse(first.invite.expiresAt) - Date.parse(first.invite.createdAt)).toBe(
    7 * 24 * 60 * 60_000,
  );

  expect(await refusal(signUpWith(team, "cin_unknown", "grace@example.com"))).toBe(
    "invite-unknown",
  );

  expect(await refusal(signUpWith(team, first.secret, "eve@example.com"))).toBe("invite-unknown");

  const second = await invite(team, admin.token, "Grace@example.com", "admin");

  expect(await refusal(signUpWith(team, first.secret, "grace@example.com"))).toBe("invite-unknown");

  expect(
    (await read(InviteDetails, call(team, "GET", "/v1/invite", { token: second.secret }))).invite,
  ).toEqual(second.invite);

  const grace = await read(SignedIn, signUpWith(team, second.secret, "grace@example.com"));

  expect(grace.session.member.role).toBe("admin");
  expect(await refusal(signUpWith(team, second.secret, "grace@example.com"))).toBe(
    "invite-unknown",
  );

  expect(
    await refusal(
      call(team, "POST", "/v1/invites", {
        token: admin.token,
        body: { email: "grace@example.com", role: "member" },
      }),
    ),
  ).toBe("email-taken");

  const revoked = await invite(team, admin.token, "linus@example.com");

  await read(
    InviteList,
    call(team, "DELETE", `/v1/invites/${revoked.invite.id}`, { token: admin.token }),
  );

  expect(await refusal(signUpWith(team, revoked.secret, "linus@example.com"))).toBe(
    "invite-unknown",
  );

  const expired = await invite(team, admin.token, "ken@example.com");

  await team.stop();
  runSql(team.dataDir, "UPDATE invites SET expires_at = '2020-01-01T00:00:00.000Z'");

  const restarted = await startTeam({ dataDir: team.dataDir });

  expect(await refusal(signUpWith(restarted, expired.secret, "ken@example.com"))).toBe(
    "invite-unknown",
  );

  expect(
    (await read(InviteList, call(restarted, "GET", "/v1/invites", { token: admin.token }))).invites,
  ).toEqual([]);
});

function runSql(dataDir: string, statement: string): void {
  const ran = spawnSync(
    node,
    [
      "-e",
      `new (require("better-sqlite3"))(${JSON.stringify(join(dataDir, "team.sqlite"))}).exec(${JSON.stringify(statement)})`,
    ],
    { cwd: resolve(import.meta.dir, ".."), encoding: "utf8" },
  );

  expect(ran.stderr).toBe("");
}

test("sessions survive a restart, end on sign-out and removal, and expire unused", async () => {
  const team = await startTeam();
  const admin = await setUp(team);
  const { secret } = await invite(team, admin.token, "grace@example.com");
  const grace = await read(SignedIn, signUpWith(team, secret, "grace@example.com"));
  const session = (running: Running, token: string) =>
    call(running, "GET", "/v1/session", { token });

  expect(await refusal(signIn(team, "ada@example.com", "wrong"))).toBe("invalid-credentials");
  expect(await refusal(signIn(team, "nobody@example.com"))).toBe("invalid-credentials");

  const second = await read(SignedIn, signIn(team, "ADA@example.com"));

  expect((await call(team, "DELETE", "/v1/session", { token: second.token })).status).toBe(204);
  expect(await refusal(session(team, second.token))).toBe("unauthorized");

  await team.stop();
  const restarted = await startTeam({ dataDir: team.dataDir });

  expect((await read(TeamSession, session(restarted, admin.token))).member.name).toBe("Ada");

  await read(
    MemberList,
    call(restarted, "DELETE", `/v1/members/${grace.session.member.id}`, { token: admin.token }),
  );

  expect(await refusal(session(restarted, grace.token))).toBe("unauthorized");
  expect(await refusal(signIn(restarted, "grace@example.com"))).toBe("invalid-credentials");
  expect(
    await refusal(
      call(restarted, "POST", "/v1/member-tokens", {
        token: grace.token,
        body: { audience: randomUUID() },
      }),
    ),
  ).toBe("unauthorized");

  await restarted.stop();
  runSql(
    team.dataDir,
    `UPDATE sessions SET last_seen_at = '${new Date(Date.now() - 31 * 24 * 60 * 60_000).toISOString()}'`,
  );

  expect(await refusal(session(await startTeam({ dataDir: team.dataDir }), admin.token))).toBe(
    "unauthorized",
  );
});

test("only admins manage people, and the team keeps an admin", async () => {
  const team = await startTeam();
  const admin = await setUp(team);
  const { secret } = await invite(team, admin.token, "grace@example.com");
  const grace = await read(SignedIn, signUpWith(team, secret, "grace@example.com"));
  const pending = await invite(team, admin.token, "linus@example.com");
  const ada = `/v1/members/${admin.session.member.id}`;
  const other = `/v1/members/${grace.session.member.id}`;

  expect(
    (await read(MemberList, call(team, "GET", "/v1/members", { token: grace.token }))).members.map(
      ({ name, role }) => `${name}: ${role}`,
    ),
  ).toEqual(["Ada: admin", "Grace: member"]);

  expect(
    (await read(InviteList, call(team, "GET", "/v1/invites", { token: grace.token }))).invites,
  ).toEqual([pending.invite]);

  for (const [method, path, body] of [
    ["POST", "/v1/invites", { email: "eve@example.com", role: "admin" }],
    ["DELETE", `/v1/invites/${pending.invite.id}`, undefined],
    ["PATCH", other, { role: "admin" }],
    ["DELETE", ada, undefined],
  ] as const) {
    expect(await refusal(call(team, method, path, { token: grace.token, body }))).toBe("forbidden");
    expect(await refusal(call(team, method, path, { body }))).toBe("unauthorized");
  }

  const demote: Call = { token: admin.token, body: { role: "member" } };

  expect(await refusal(call(team, "PATCH", ada, demote))).toBe("last-admin");
  expect(await refusal(call(team, "DELETE", ada, { token: admin.token }))).toBe("self-removal");

  await read(
    MemberList,
    call(team, "PATCH", other, { token: admin.token, body: { role: "admin" } }),
  );

  await read(MemberList, call(team, "PATCH", ada, demote));

  expect(await refusal(call(team, "DELETE", other, { token: admin.token }))).toBe("forbidden");
  expect(await refusal(call(team, "DELETE", other, { token: grace.token }))).toBe("self-removal");
});

test("a member token names the team, the member and one server, for 15 minutes", async () => {
  const team = await startTeam();
  const admin = await setUp(team);
  const { publicKey, team: described } = await read(TeamHostInfo, call(team, "GET", "/v1/team"));
  const audience = randomUUID();
  const { token, expiresAt } = await read(
    MemberToken,
    call(team, "POST", "/v1/member-tokens", { token: admin.token, body: { audience } }),
  );

  const claims = claimsOf(token, publicKey);

  expect(claims).toMatchObject({
    iss: described.id,
    aud: audience,
    sub: admin.session.member.id,
    name: "Ada",
  });

  expect(claims.exp - claims.iat).toBe(15 * 60);
  expect(Date.parse(expiresAt)).toBe(claims.exp * 1000);
});

test("secrets are stored as hashes, in files only the owner can read", async () => {
  const team = await startTeam();
  const code = team.setupCode();
  const admin = await setUp(team);
  const pending = await invite(team, admin.token, "grace@example.com");

  await team.stop();

  const files = readdirSync(team.dataDir);
  const stored = files.map((file) => readFileSync(join(team.dataDir, file), "latin1")).join("");

  for (const secret of [code, admin.token, pending.secret, password])
    expect(stored).not.toContain(secret);

  for (const file of files) expect(statSync(join(team.dataDir, file)).mode & 0o077).toBe(0);

  for (const secret of [admin.token, pending.secret, password, "ada@example.com"])
    expect(team.output()).not.toContain(secret);
});

test("without its signing key the team host refuses to start instead of making another", async () => {
  const team = await startTeam();
  const file = join(team.dataDir, "signing-key.pem");

  await team.stop();
  renameSync(file, `${file}.kept`);

  await expect(startTeam({ dataDir: team.dataDir })).rejects.toThrow("signing-key.pem is missing");

  const other = await startTeam();

  await other.stop();
  writeFileSync(file, readFileSync(join(other.dataDir, "signing-key.pem")));

  await expect(startTeam({ dataDir: team.dataDir })).rejects.toThrow("isn't this team's key");

  renameSync(`${file}.kept`, file);
  await startTeam({ dataDir: team.dataDir });
});

test("wrong passwords are rate limited per email and per address, not across people", async () => {
  const team = await startTeam();

  await setUp(team);

  const guesses = await Promise.all(
    Array.from({ length: 25 }, (_, index) =>
      signIn(team, "ada@example.com", "wrong", `203.0.113.${index}`),
    ),
  );

  expect(guesses.filter((response) => response.status === 429)).toHaveLength(5);
  expect(await refusal(signIn(team, "ada@example.com", password, "203.0.113.200"))).toBe(
    "rate-limited",
  );

  const sprayed = await Promise.all(
    Array.from({ length: 25 }, (_, index) =>
      signIn(team, `person${index}@example.com`, "wrong", "198.51.100.1"),
    ),
  );

  expect(sprayed.filter((response) => response.status === 429)).toHaveLength(5);
  expect(await refusal(signIn(team, "someone@example.com", "wrong", "198.51.100.2"))).toBe(
    "invalid-credentials",
  );
}, 20_000);

test("a member joins with GitHub only when it verified the invited email, then signs in with it", async () => {
  const { team, fake } = await teamWithGitHub();

  expect((await read(TeamHostInfo, call(team, "GET", "/v1/team"))).signInMethods).toEqual([
    { type: "password" },
    { type: "github" },
  ]);

  fake.signInAs(github(1, "ada-hub", "ada@example.com"));

  const admin = await finished(
    await throughGitHub(team, {
      type: "join",
      admission: { type: "setup", setupCode: team.setupCode(), teamName: "Kitchen" },
    }),
  );

  if (admin.type !== "signed-in") throw new Error("Expected a session");

  expect(admin.session).toMatchObject({
    member: { name: "ada-hub", email: "ada@example.com", role: "admin" },
    hasPassword: false,
    githubLogin: "ada-hub",
  });

  const { secret } = await invite(team, admin.token, "grace@example.com");
  const join: GitHubIntent = { type: "join", admission: { type: "invite", secret } };

  fake.signInAs({
    ...github(2, "grace-hub", "other@example.com"),
    emails: [
      { email: "other@example.com", primary: true, verified: true },
      { email: "grace@example.com", primary: false, verified: false },
    ],
  });

  expect(await refusedGitHub(await throughGitHub(team, join))).toBe("github-email");

  fake.signInAs(github(2, "grace-hub", "other@example.com", "Grace@example.com"));

  expect(await finished(await throughGitHub(team, join))).toMatchObject({
    session: { member: { email: "grace@example.com", role: "member" } },
  });

  fake.signInAs(github(2, "grace-renamed", "elsewhere@example.com"));

  expect(await finished(await throughGitHub(team, { type: "sign-in" }))).toMatchObject({
    session: { member: { email: "grace@example.com" }, githubLogin: "grace-renamed" },
  });

  expect(await refusal(signIn(team, "grace@example.com", ""))).toBe("invalid-credentials");
  expect(await refusal(call(team, "DELETE", "/v1/session/github", { token: admin.token }))).toBe(
    "password-required",
  );
});

test("a matching GitHub email never opens a password account until its owner connects it", async () => {
  const { team, fake } = await teamWithGitHub();
  const admin = await setUp(team);
  const account = github(1, "ada-hub", "ada@example.com");

  fake.signInAs(account);

  expect(await refusedGitHub(await throughGitHub(team, { type: "sign-in" }))).toBe(
    "github-unknown",
  );

  expect(
    await finished(await throughGitHub(team, { type: "connect" }, { token: admin.token })),
  ).toMatchObject({ type: "connected", session: { githubLogin: "ada-hub", hasPassword: true } });

  expect(await finished(await throughGitHub(team, { type: "sign-in" }))).toMatchObject({
    session: { member: { id: admin.session.member.id } },
  });

  const { secret } = await invite(team, admin.token, "grace@example.com");
  const grace = await read(SignedIn, signUpWith(team, secret, "grace@example.com"));

  expect(
    await refusedGitHub(await throughGitHub(team, { type: "connect" }, { token: grace.token })),
  ).toBe("github-taken");

  const late = await throughGitHub(team, { type: "connect" }, { token: grace.token });

  await call(team, "DELETE", "/v1/session", { token: grace.token });

  expect(await refusedGitHub(late)).toBe("unauthorized");

  await read(TeamSession, call(team, "DELETE", "/v1/session/github", { token: admin.token }));

  expect(await refusedGitHub(await throughGitHub(team, { type: "sign-in" }))).toBe(
    "github-unknown",
  );
});

test("a GitHub result only works once, with the verifier of the app that asked, and leaves no token behind", async () => {
  const { team, fake } = await teamWithGitHub();
  const admin = await setUp(team);

  fake.signInAs(github(1, "ada-hub", "ada@example.com"));
  await finished(await throughGitHub(team, { type: "connect" }, { token: admin.token }));

  const stolen = await throughGitHub(
    team,
    { type: "sign-in" },
    { verifier: randomBytes(32).toString("base64url") },
  );

  expect(await refusedGitHub(stolen)).toBe("github-failed");

  const used = await throughGitHub(team, { type: "sign-in" });

  await finished(used);

  expect(await refusedGitHub(used)).toBe("github-failed");

  fake.signInAs(null);

  expect(await refusedGitHub(await throughGitHub(team, { type: "sign-in" }))).toBe(
    "github-cancelled",
  );

  const unknown = await fetch(`${team.url}/v1/github/callback?state=forged&code=x`, {
    redirect: "manual",
  });

  expect(unknown.status).toBe(410);

  await team.stop();

  const stored = readdirSync(team.dataDir)
    .map((file) => readFileSync(join(team.dataDir, file), "latin1"))
    .join("");

  expect(fake.issuedTokens().length).toBeGreaterThan(0);

  for (const token of fake.issuedTokens()) {
    expect(stored).not.toContain(token);
    expect(team.output()).not.toContain(token);
  }
});

test("a partial GitHub configuration or an unsafe address stops the start with a message", () => {
  const run = (environment: Record<string, string>, ...args: ReadonlyArray<string>) =>
    spawnSync(node, [entry, "serve", ...args], {
      env: { PATH: process.env.PATH, HOME: temporaryDirectory(), ...environment },
      encoding: "utf8",
    });

  const partial = run({
    CHEF_TEAM_GITHUB_CLIENT_ID: "Iv1.fake",
    CHEF_TEAM_URL: "https://t.example",
  });

  expect(partial.status).toBe(2);
  expect(partial.stderr).toContain("Set all three, or none.");

  const clear = run({}, "--url", "http://team.example.com");

  expect(clear.status).toBe(2);
  expect(clear.stderr).toContain("must be an https address");
});

test("unreadable, oversized and unknown requests are refused", async () => {
  const team = await startTeam();
  const post = (body: string) => fetch(`${team.url}/v1/sign-in`, { method: "POST", body });

  expect(await refusal(post("{"))).toBe("invalid-request");
  expect(await refusal(post(JSON.stringify({ email: "x".repeat(20_000) })))).toBe(
    "invalid-request",
  );

  expect(await refusal(call(team, "GET", "/v1/members/not-an-id"))).toBe("not-found");
  expect(await refusal(call(team, "GET", "/constructor"))).toBe("not-found");
  expect(
    await refusal(
      call(team, "POST", "/v1/github/attempts", {
        body: {
          intent: { type: "sign-in" },
          challenge: randomBytes(32).toString("base64url"),
          returnPort: 45_678,
          deviceName: "Laptop",
        },
      }),
    ),
  ).toBe("github-unavailable");
});
