import assert from "node:assert/strict";
import { generateKeyPairSync, type KeyObject, randomBytes, randomUUID, sign } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  allCommandScopes,
  type Command,
  type ErrorCode,
  protocolVersion,
  type Response,
} from "@chef/protocol";
import { memberTokenPrefix, type MemberTokenClaims, TeamPublicKey } from "@chef/protocol/team";
import { Effect, Schema } from "effect";

import { type Daemon, type DaemonClient, withDaemon } from "./daemon-client";

const token = randomBytes(32).toString("base64url");
const address = `127.0.0.1:${20_000 + Math.floor(Math.random() * 20_000)}`;

const environment: NodeJS.ProcessEnv = {
  ...process.env,
  CHEF_DAEMON_TCP: address,
  CHEF_DAEMON_TOKEN: token,
  CHEF_DAEMON_TOKEN_SCOPES: allCommandScopes.filter((scope) => scope !== "admin").join(","),
};

delete environment.CHEF_DAEMON_MANAGED;

const Refusal = Schema.Struct({ error: Schema.String });

function newTeam(name: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const { x } = Schema.decodeUnknownSync(Schema.Struct({ x: TeamPublicKey }))(
    publicKey.export({ format: "jwk" }),
  );

  return {
    privateKey,
    team: { id: randomUUID(), name, address: "https://team.example.com", publicKey: x },
  };
}

const encode = <Value>(value: Value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function signed(
  key: KeyObject,
  claims: MemberTokenClaims,
  header: { alg: string; typ: string } = { alg: "EdDSA", typ: "chef-member+jwt" },
): string {
  const content = `${encode(header)}.${encode(claims)}`;

  return `${memberTokenPrefix}${content}.${sign(null, Buffer.from(content), key).toString("base64url")}`;
}

const ticket = (bearer: string) =>
  Effect.promise(async () => {
    const response = await fetch(`http://${address}/v1/ws-ticket`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}` },
    });

    return response.ok
      ? "accepted"
      : Schema.decodeUnknownSync(Refusal)(await response.json()).error;
  });

const hello = (client: DaemonClient) =>
  client.request({ type: "hello", protocolVersion, client: { kind: "desktop", version: "test" } });

const errorCode = (response: Response): ErrorCode | undefined =>
  response.type === "error" ? response.code : undefined;

const kitchen = newTeam("Kitchen");
const bakery = newTeam("Bakery");

const linkCommand = ({ team }: typeof kitchen): Command => ({ type: "link-team", team });

const admission = (daemon: Daemon) =>
  Effect.gen(function* () {
    const owner = yield* daemon.unix();
    const greeting = yield* hello(owner);

    assert.ok(greeting.type === "hello");
    assert.equal(greeting.capabilities["team-link"], true);

    const claims = (lifetime = 900): MemberTokenClaims => {
      const now = Math.floor(Date.now() / 1000);

      return {
        iss: kitchen.team.id,
        aud: greeting.environmentId,
        sub: randomUUID(),
        name: "Grace",
        iat: now,
        exp: now + lifetime,
      };
    };

    const valid = signed(kitchen.privateKey, claims());

    assert.equal(yield* ticket(valid), "token-refused", "an unlinked server admits no member");

    const device = yield* daemon.tcp(address, token);

    yield* hello(device);
    assert.equal(errorCode(yield* device.request(linkCommand(kitchen))), "forbidden");
    assert.equal(errorCode(yield* device.request({ type: "team-link" })), "forbidden");

    const linked = yield* owner.request(linkCommand(kitchen));

    assert.ok(linked.type === "team-link");
    assert.equal(linked.link?.name, "Kitchen");
    assert.equal(errorCode(yield* owner.request(linkCommand(bakery))), "team-already-linked");
    assert.equal(
      errorCode(
        yield* owner.request({
          type: "link-team",
          team: { ...kitchen.team, publicKey: bakery.team.publicKey },
        }),
      ),
      "team-already-linked",
    );

    const [header = "", , signature = ""] = valid.slice(memberTokenPrefix.length).split(".");
    const refused = {
      "another team's key": signed(bakery.privateKey, claims()),
      "another team": signed(kitchen.privateKey, { ...claims(), iss: bakery.team.id }),
      "another server": signed(kitchen.privateKey, { ...claims(), aud: randomUUID() }),
      "altered claims": `${memberTokenPrefix}${header}.${encode(claims(800))}.${signature}`,
      "no signature": `${memberTokenPrefix}${header}.${encode(claims())}.`,
      "another algorithm": signed(kitchen.privateKey, claims(), {
        alg: "none",
        typ: "chef-member+jwt",
      }),
      "a lifetime over 15 minutes": signed(kitchen.privateKey, claims(3600)),
      "issued in the future": signed(kitchen.privateKey, {
        ...claims(),
        iat: claims().iat + 600,
        exp: claims().exp + 600,
      }),
      garbage: `${memberTokenPrefix}garbage`,
    };

    for (const [reason, bearer] of Object.entries(refused))
      assert.equal(yield* ticket(bearer), "token-refused", reason);

    assert.equal(yield* ticket(signed(kitchen.privateKey, claims(-1))), "token-expired");
    assert.equal(yield* ticket(valid), "accepted");

    return { owner, device, claims, valid };
  });

const memberReach = (
  daemon: Daemon,
  { owner, device, claims, valid }: Effect.Success<ReturnType<typeof admission>>,
) =>
  Effect.gen(function* () {
    const member = yield* daemon.tcp(address, valid);
    const greeting = yield* hello(member);

    assert.ok(greeting.type === "hello");
    assert.deepEqual(greeting.scopes, []);

    const attempts: ReadonlyArray<Command> = [
      { type: "snapshot" },
      { type: "team-link" },
      { type: "list-devices" },
      { type: "pairing-preview" },
      { type: "rename-machine", name: "Hijacked" },
      { type: "thread", missionId: randomUUID(), after: 0 },
      { type: "open-terminal", missionId: randomUUID(), cols: 80, rows: 24 },
    ];

    for (const command of attempts)
      assert.equal(errorCode(yield* member.request(command)), "forbidden", command.type);

    const renamed = yield* owner.request({ type: "rename-machine", name: "Pantry" });

    assert.equal(renamed.type, "snapshot");
    assert.equal((yield* device.request({ type: "snapshot" })).type, "snapshot");
    assert.ok(device.pushes.some((push) => push.type === "snapshot-changed"));
    assert.deepEqual(member.pushes, [], "a member receives no event");

    const brief = yield* daemon.tcp(address, signed(kitchen.privateKey, claims(2)));

    assert.equal((yield* hello(brief)).type, "hello");
    assert.equal(yield* Effect.promise(() => brief.closed), 4401, "an expired token disconnects");

    yield* owner.request({ type: "unlink-team" });
    assert.equal(yield* Effect.promise(() => member.closed), 4401, "unlinking disconnects members");
    assert.equal(yield* ticket(valid), "token-refused");
    assert.equal((yield* device.request({ type: "snapshot" })).type, "snapshot");
    assert.ok((yield* owner.request(linkCommand(bakery))).type === "team-link");

    owner.close();
    device.close();
  });

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-team-link-"))),
    (dataDir) =>
      Effect.gen(function* () {
        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.flatMap(admission(daemon), (linked) => memberReach(daemon, linked)),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const owner = yield* daemon.unix();
            const kept = yield* owner.request({ type: "team-link" });

            assert.ok(kept.type === "team-link" && kept.link?.name === "Bakery");

            const wrong = `${memberTokenPrefix}wrong`;
            const answers = yield* Effect.forEach(Array.from({ length: 21 }), () => ticket(wrong));

            assert.equal(answers.at(-1), "rate-limited", "refused tokens count as failures");
            owner.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log(
  "The linked server admitted only its team's valid tokens, and members reached nothing.",
);
