import {
  type Admission,
  type GitHubAttemptRequest,
  type GitHubFinished,
  type MemberRole,
  type SignedIn,
  type SignInRequest,
  type SignUpRequest,
  type TeamHostInfo,
  teamProtocolVersion,
  type TeamSession,
  teamSessionPrefix,
  inviteSecretPrefix,
} from "@chef/protocol/team";
import { log } from "evlog";

import packageJson from "../package.json" with { type: "json" };
import { TeamError } from "./errors";
import { GitHubAttempts } from "./github-attempts";
import type { GitHubConfig } from "./options";
import { AttemptLimiter } from "./rate-limit";
import { hashPassword, newSecret, passwordMatches } from "./secrets";
import type { SigningKey } from "./signing-key";
import type { SessionRecord, Store, StoredTeam } from "./store";

export class TeamHost {
  private readonly limiter = new AttemptLimiter();
  private readonly github: GitHubAttempts | null;

  constructor(
    private readonly store: Store,
    private readonly key: SigningKey,
    github: GitHubConfig | null,
  ) {
    this.github = github && new GitHubAttempts(github);
  }

  async info(): Promise<TeamHostInfo> {
    const team = await this.team();

    return {
      teamProtocolVersion,
      version: packageJson.version,
      team: { id: team.id, name: team.name },
      publicKey: this.key.publicKey,
      setup: !(await this.store.hasMembers()),
      signInMethods: [{ type: "password" }, ...(this.github ? [{ type: "github" as const }] : [])],
    };
  }

  invite(secret: string, address: string) {
    return this.limiter.guard([address], async () => {
      const invite = await this.store.invite(secret);

      if (!invite) throw new TeamError("invite-unknown");

      return { invite };
    });
  }

  signUp(request: SignUpRequest, address: string): Promise<SignedIn> {
    return this.limiter.guard([address], async () => {
      await this.store.checkAdmission(request.admission, request.email);

      const member = await this.store.join(
        {
          name: request.name,
          email: request.email,
          passwordHash: await hashPassword(request.password),
          github: null,
        },
        request.admission,
      );

      log.info({ action: "team_member_joined", memberId: member.id, method: "password" });

      return this.signedIn(member.id, request.deviceName);
    });
  }

  signIn(request: SignInRequest, address: string): Promise<SignedIn> {
    return this.limiter.guard(
      [address, `email:${request.email.trim().toLowerCase()}`],
      async () => {
        const account = await this.store.accountByEmail(request.email);

        if (!(await passwordMatches(request.password, account?.passwordHash ?? null)) || !account)
          throw new TeamError("invalid-credentials");

        log.info({
          action: "team_member_signed_in",
          memberId: account.member.id,
          method: "password",
        });

        return this.signedIn(account.member.id, request.deviceName);
      },
    );
  }

  startGitHub(request: GitHubAttemptRequest, sessionToken: string | null, address: string) {
    const github = this.offeredGitHub();

    return this.limiter.guard([address], async () => {
      if (request.intent.type === "join")
        await this.store.checkAdmission(request.intent.admission, null);

      if (request.intent.type === "connect") await this.session(sessionToken);

      return { url: github.start(request, sessionToken) };
    });
  }

  returnFromGitHub(query: URLSearchParams): Promise<string | null> {
    return this.offeredGitHub().callback(query);
  }

  finishGitHub(code: string, verifier: string, address: string): Promise<GitHubFinished> {
    const github = this.offeredGitHub();

    return this.limiter.guard([address], async () => {
      const { intent, profile, deviceName, sessionToken } = github.finish(code, verifier);

      if (intent.type === "connect") {
        const { account } = await this.session(sessionToken);

        await this.store.connectGitHub(account.member.id, profile.identity);
        log.info({ action: "team_github_connected", memberId: account.member.id });

        return {
          type: "connected",
          session: await this.describe(await this.session(sessionToken)),
        };
      }

      const member =
        intent.type === "join"
          ? await this.store.join(
              {
                name: profile.name,
                email: await this.githubEmail(intent.admission, profile.verifiedEmails),
                passwordHash: null,
                github: profile.identity,
              },
              intent.admission,
            )
          : await this.store.memberByGitHub(profile.identity);

      if (!member) throw new TeamError("github-unknown");

      log.info({
        action: intent.type === "join" ? "team_member_joined" : "team_member_signed_in",
        memberId: member.id,
        method: "github",
      });

      return { type: "signed-in", ...(await this.signedIn(member.id, deviceName)) };
    });
  }

  async disconnectGitHub(session: SessionRecord): Promise<void> {
    await this.store.disconnectGitHub(session.account.member.id);
    log.info({ action: "team_github_disconnected", memberId: session.account.member.id });
  }

  async session(token: string | null): Promise<SessionRecord> {
    const session = token?.startsWith(teamSessionPrefix) ? await this.store.session(token) : null;

    if (!session) throw new TeamError("unauthorized");

    return session;
  }

  async admin(token: string | null): Promise<SessionRecord> {
    const session = await this.session(token);

    if (session.account.member.role !== "admin") throw new TeamError("forbidden");

    return session;
  }

  async describe({ account }: SessionRecord): Promise<TeamSession> {
    const { id, name } = await this.team();

    return {
      team: { id, name },
      member: account.member,
      hasPassword: account.passwordHash !== null,
      githubLogin: account.githubLogin,
    };
  }

  async signOut(session: SessionRecord): Promise<void> {
    await this.store.endSession(session.id);
    log.info({ action: "team_member_signed_out", memberId: session.account.member.id });
  }

  async members() {
    return { members: await this.store.members() };
  }

  async setRole(memberId: string, role: MemberRole) {
    await this.store.setRole(memberId, role);
    log.info({ action: "team_role_changed", memberId, role });

    return this.members();
  }

  async removeMember(actor: SessionRecord, memberId: string) {
    if (actor.account.member.id === memberId) throw new TeamError("self-removal");

    await this.store.removeMember(memberId);
    log.info({ action: "team_member_removed", memberId });

    return this.members();
  }

  async invites() {
    return { invites: await this.store.invites() };
  }

  async createInvite(email: string, role: MemberRole) {
    const secret = newSecret(inviteSecretPrefix);
    const invite = await this.store.createInvite(email, role, secret);

    log.info({ action: "team_member_invited", inviteId: invite.id, role });

    return { invite, secret };
  }

  async revokeInvite(inviteId: string) {
    await this.store.revokeInvite(inviteId);
    log.info({ action: "team_invite_revoked", inviteId });

    return this.invites();
  }

  async memberToken({ account }: SessionRecord, audience: string) {
    return this.key.memberToken((await this.team()).id, account.member, audience);
  }

  private async team(): Promise<StoredTeam> {
    const team = await this.store.team();

    if (!team) throw new Error("The team is missing from the database");

    return team;
  }

  private offeredGitHub(): GitHubAttempts {
    if (!this.github) throw new TeamError("github-unavailable");

    return this.github;
  }

  private async githubEmail(
    admission: Admission,
    verified: ReadonlyArray<string>,
  ): Promise<string> {
    if (admission.type === "setup") {
      const [primary] = verified;

      if (!primary) throw new TeamError("github-email");

      return primary;
    }

    const invite = await this.store.invite(admission.secret);

    if (!invite) throw new TeamError("invite-unknown");

    if (!verified.some((email) => email.toLowerCase() === invite.email.toLowerCase()))
      throw new TeamError("github-email");

    return invite.email;
  }

  private async signedIn(memberId: string, deviceName: string): Promise<SignedIn> {
    const token = newSecret(teamSessionPrefix);

    await this.store.createSession(memberId, deviceName, token);

    return { session: await this.describe(await this.session(token)), token };
  }
}
