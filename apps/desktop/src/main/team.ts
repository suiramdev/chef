import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";

import { UUID } from "@chef/domain";
import {
  Admission,
  type GitHubIntent,
  Invite,
  InviteCreated,
  InviteDetails,
  inviteLink,
  InviteList,
  type InviteRequest,
  type Member,
  MemberEmail,
  MemberList,
  MemberRole,
  type MemberRoleRequest,
  parseInviteLink,
  SignedIn,
  SignInMethod,
  type SignInRequest,
  type SignUpRequest,
  Team as TeamIdentity,
  type TeamHostInfo,
  TeamPublicKey,
  TeamSession,
} from "@chef/protocol/team";
import { Match, Schema } from "effect";

import type { TokenVault } from "./servers";
import {
  callTeam,
  endTeamSession,
  teamHostInfo,
  teamHostUrl,
  TeamRequestFailed,
} from "./team-client";
import { signInWithGitHub } from "./team-github";

const StoredMembership = Schema.Struct({
  version: Schema.Literal(1),
  address: Schema.String,
  publicKey: TeamPublicKey,
  session: TeamSession,
  sealedToken: Schema.NullOr(Schema.String),
});

type StoredMembership = typeof StoredMembership.Type;

const decodeStored = Schema.decodeUnknownSync(Schema.fromJsonString(StoredMembership));

export type TeamMembership = {
  readonly address: string;
  readonly session: TeamSession;
  readonly status: "signed-in" | "unreachable" | "signed-out";
};

export type TeamOffer = {
  readonly address: string;
  readonly team: typeof TeamIdentity.Type;
  readonly setup: boolean;
  readonly signInMethods: ReadonlyArray<SignInMethod>;
  readonly invite: Invite | null;
};

export type TeamPeople = {
  readonly members: ReadonlyArray<Member>;
  readonly invites: ReadonlyArray<Invite>;
  readonly offersGitHub: boolean;
};

export type TeamActionResult = {
  readonly people: TeamPeople;
  readonly inviteLink: string | null;
};

export const TeamAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("list") }),
  Schema.Struct({ type: Schema.Literal("invite"), email: MemberEmail, role: MemberRole }),
  Schema.Struct({ type: Schema.Literal("revoke-invite"), inviteId: UUID }),
  Schema.Struct({ type: Schema.Literal("set-role"), memberId: UUID, role: MemberRole }),
  Schema.Struct({ type: Schema.Literal("remove-member"), memberId: UUID }),
  Schema.Struct({ type: Schema.Literal("connect-github") }),
  Schema.Struct({ type: Schema.Literal("disconnect-github") }),
]);

export type TeamAction = typeof TeamAction.Type;

export const decodeTeamAction = Schema.decodeUnknownSync(TeamAction);

const Text = Schema.String.check(Schema.isMaxLength(2048));

export const TeamEntry = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("sign-up"),
    address: Text,
    admission: Admission,
    name: Text,
    email: Text,
    password: Text,
  }),
  Schema.Struct({
    type: Schema.Literal("sign-in"),
    address: Text,
    email: Text,
    password: Text,
  }),
  Schema.Struct({
    type: Schema.Literal("github"),
    address: Text,
    admission: Schema.NullOr(Admission),
  }),
]);

export type TeamEntry = typeof TeamEntry.Type;

export const decodeTeamEntry = Schema.decodeUnknownSync(TeamEntry);
export const decodeTeamAddress = Schema.decodeUnknownSync(Text);

const deviceName = (): string => `Chef on ${hostname()}`.slice(0, 64);

export class TeamConnection {
  private stored: StoredMembership | null = null;
  private unreachable = false;
  private entering: AbortController | null = null;

  constructor(
    private readonly options: {
      readonly file: string;
      readonly vault: TokenVault;
      readonly openBrowser: (url: string) => Promise<void>;
      readonly changed: () => void;
    },
  ) {}

  async load(): Promise<void> {
    const text = await readFile(this.options.file, "utf8").catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return null;
      throw cause;
    });

    if (text !== null) this.stored = decodeStored(text);
  }

  membership(): TeamMembership | null {
    if (!this.stored) return null;
    const { address, session, sealedToken } = this.stored;

    return {
      address,
      session,
      status: sealedToken === null ? "signed-out" : this.unreachable ? "unreachable" : "signed-in",
    };
  }

  identity() {
    if (!this.stored) throw new TeamRequestFailed("Join a team before linking a server to it.");
    const { address, publicKey, session } = this.stored;

    return { ...session.team, address, publicKey };
  }

  async refresh(): Promise<TeamMembership | null> {
    if (!this.stored || this.stored.sealedToken === null) return this.membership();

    await this.authorized(async (address, token) => {
      const session = await callTeam(address, TeamSession, {
        method: "GET",
        path: "/v1/session",
        token,
      });

      await this.keepSession(token, session);
    }).catch((cause: unknown) => {
      if (!(cause instanceof TeamRequestFailed)) throw cause;
      if (cause.code !== "unreachable" && cause.code !== "unauthorized") throw cause;
    });

    return this.membership();
  }

  act(action: TeamAction): Promise<TeamActionResult> {
    return this.authorized(async (address, token) => {
      const created = await this.apply(address, token, action);

      return { inviteLink: created, people: await this.people(address, token) };
    });
  }

  async inspect(addressOrLink: string): Promise<TeamOffer> {
    const link = parseInviteLink(addressOrLink);

    if (!link && addressOrLink.trim().startsWith("chef://"))
      throw new TeamRequestFailed(
        "This isn't a complete invite link. Copy it again from the person who invited you.",
      );

    const address = teamHostUrl(link?.host ?? addressOrLink);
    const info = await teamHostInfo(address);
    const invite = link
      ? await callTeam(address, InviteDetails, {
          method: "GET",
          path: "/v1/invite",
          token: link.secret,
        })
      : null;

    return {
      address,
      team: info.team,
      setup: info.setup,
      signInMethods: info.signInMethods,
      invite: invite?.invite ?? null,
    };
  }

  async enter(entry: TeamEntry): Promise<TeamMembership> {
    this.assertCanEnter();

    const address = teamHostUrl(entry.address);

    await this.cancellable(async (signal) => {
      const info = await teamHostInfo(address);
      const signedIn = await this.signIn(address, entry, signal);

      this.assertCanEnter();
      await this.keep(address, info, signedIn);
    });

    const joined = this.membership();

    if (!joined) throw new TeamRequestFailed("Joining the team didn't finish. Try again.");

    return joined;
  }

  cancelEntry(): void {
    this.entering?.abort();
  }

  async signOut(): Promise<{ readonly ended: boolean }> {
    const { stored } = this;

    this.stored = null;
    this.unreachable = false;
    await rm(this.options.file, { force: true });
    this.options.changed();

    if (!stored || stored.sealedToken === null) return { ended: true };

    return Promise.resolve(stored.sealedToken)
      .then((sealed) => endTeamSession(stored.address, this.options.vault.open(sealed)))
      .then(
        () => ({ ended: true }),
        (cause: unknown) => ({
          ended: cause instanceof TeamRequestFailed && cause.code === "unauthorized",
        }),
      );
  }

  close(): void {
    this.cancelEntry();
  }

  private cancellable<A>(run: (signal: AbortSignal) => Promise<A>): Promise<A> {
    const entering = new AbortController();

    this.entering?.abort();
    this.entering = entering;

    return run(entering.signal).finally(() => {
      if (this.entering === entering) this.entering = null;
    });
  }

  private apply(address: string, token: string, action: TeamAction): Promise<string | null> {
    return Match.value(action).pipe(
      Match.withReturnType<Promise<string | null>>(),
      Match.when({ type: "list" }, () => Promise.resolve(null)),
      Match.when({ type: "invite" }, async ({ email, role }) => {
        const body: typeof InviteRequest.Type = { email, role };
        const { secret } = await callTeam(address, InviteCreated, {
          method: "POST",
          path: "/v1/invites",
          token,
          body,
        });

        return inviteLink(address, secret);
      }),
      Match.when({ type: "revoke-invite" }, async ({ inviteId }) => {
        await callTeam(address, InviteList, {
          method: "DELETE",
          path: `/v1/invites/${inviteId}`,
          token,
        });

        return null;
      }),
      Match.when({ type: "set-role" }, async ({ memberId, role }) => {
        const body: typeof MemberRoleRequest.Type = { role };

        await callTeam(address, MemberList, {
          method: "PATCH",
          path: `/v1/members/${memberId}`,
          token,
          body,
        });

        return null;
      }),
      Match.when({ type: "remove-member" }, async ({ memberId }) => {
        await callTeam(address, MemberList, {
          method: "DELETE",
          path: `/v1/members/${memberId}`,
          token,
        });

        return null;
      }),
      Match.when({ type: "connect-github" }, () =>
        this.cancellable(async (signal) => {
          await signInWithGitHub({
            url: address,
            intent: { type: "connect" },
            deviceName: deviceName(),
            token,
            signal,
            openBrowser: this.options.openBrowser,
          });

          return null;
        }),
      ),
      Match.when({ type: "disconnect-github" }, async () => {
        await callTeam(address, TeamSession, {
          method: "DELETE",
          path: "/v1/session/github",
          token,
        });

        return null;
      }),
      Match.exhaustive,
    );
  }

  private async people(address: string, token: string): Promise<TeamPeople> {
    const [session, { members }, { invites }, { signInMethods }] = await Promise.all([
      callTeam(address, TeamSession, { method: "GET", path: "/v1/session", token }),
      callTeam(address, MemberList, { method: "GET", path: "/v1/members", token }),
      callTeam(address, InviteList, { method: "GET", path: "/v1/invites", token }),
      teamHostInfo(address),
    ]);

    await this.keepSession(token, session);

    return {
      members,
      invites,
      offersGitHub: signInMethods.some((method) => method.type === "github"),
    };
  }

  private assertCanEnter(): void {
    if (this.stored && this.stored.sealedToken !== null)
      throw new TeamRequestFailed(
        `Chef joins one team at a time. Sign out of ${this.stored.session.team.name} first.`,
      );

    if (!this.options.vault.available())
      throw new TeamRequestFailed(
        "Chef can't keep you signed in on this computer: the system keychain isn't available.",
      );
  }

  private signIn(address: string, entry: TeamEntry, signal: AbortSignal): Promise<SignedIn> {
    return Match.value(entry).pipe(
      Match.withReturnType<Promise<SignedIn>>(),
      Match.when({ type: "sign-up" }, ({ admission, name, email, password }) => {
        const body: SignUpRequest = {
          admission,
          name: name.trim(),
          email: email.trim(),
          password,
          deviceName: deviceName(),
        };

        return callTeam(address, SignedIn, { method: "POST", path: "/v1/sign-up", body });
      }),
      Match.when({ type: "sign-in" }, ({ email, password }) => {
        const body: SignInRequest = { email: email.trim(), password, deviceName: deviceName() };

        return callTeam(address, SignedIn, { method: "POST", path: "/v1/sign-in", body });
      }),
      Match.when({ type: "github" }, async ({ admission }) => {
        const intent: GitHubIntent = admission ? { type: "join", admission } : { type: "sign-in" };

        const finished = await signInWithGitHub({
          url: address,
          intent,
          signal,
          token: null,
          deviceName: deviceName(),
          openBrowser: this.options.openBrowser,
        });

        if (finished.type !== "signed-in")
          throw new TeamRequestFailed("GitHub sign-in didn't finish. Try again.");

        return finished;
      }),
      Match.exhaustive,
    );
  }

  private async authorized<A>(use: (address: string, token: string) => Promise<A>): Promise<A> {
    const { stored } = this;

    if (!stored || stored.sealedToken === null)
      throw new TeamRequestFailed("Sign in to the team again.", "unauthorized");

    const token = this.options.vault.open(stored.sealedToken);

    return use(stored.address, token).then(
      (result) => {
        this.setUnreachable(false);

        return result;
      },
      async (cause: unknown) => {
        if (cause instanceof TeamRequestFailed && cause.code === "unreachable")
          this.setUnreachable(true);

        if (
          cause instanceof TeamRequestFailed &&
          cause.code === "unauthorized" &&
          this.stored?.sealedToken === stored.sealedToken
        )
          await this.save({ ...stored, sealedToken: null });

        throw cause;
      },
    );
  }

  private async keepSession(token: string, session: TeamSession): Promise<void> {
    const { stored } = this;

    if (!stored?.sealedToken || this.options.vault.open(stored.sealedToken) !== token) return;
    if (JSON.stringify(stored.session) === JSON.stringify(session)) return;

    await this.save({ ...stored, session });
  }

  private async keep(
    address: string,
    { publicKey, team }: TeamHostInfo,
    { session, token }: SignedIn,
  ): Promise<void> {
    if (session.team.id !== team.id)
      throw new TeamRequestFailed("The team host changed while you were joining. Try again.");

    this.unreachable = false;
    await this.save({
      version: 1,
      address,
      publicKey,
      session,
      sealedToken: this.options.vault.seal(token),
    });
  }

  private async save(next: StoredMembership): Promise<void> {
    const { file } = this.options;
    const temporary = `${file}.${process.pid}.tmp`;

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
    await rename(temporary, file);
    this.stored = next;
    this.options.changed();
  }

  private setUnreachable(unreachable: boolean): void {
    if (this.unreachable === unreachable) return;
    this.unreachable = unreachable;
    this.options.changed();
  }
}
