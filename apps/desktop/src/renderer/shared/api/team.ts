import { decodeResponse, type Reply, type TeamLink } from "@chef/protocol";
import { type Admission, Invite, SignInMethod, Team, TeamSession } from "@chef/protocol/team";
import { Schema } from "effect";

export const TeamMembership = Schema.Struct({
  address: Schema.String,
  session: TeamSession,
  status: Schema.Literals(["signed-in", "unreachable", "signed-out"]),
});

export type TeamMembership = typeof TeamMembership.Type;

export const TeamOffer = Schema.Struct({
  address: Schema.String,
  team: Team,
  setup: Schema.Boolean,
  signInMethods: Schema.Array(SignInMethod),
  invite: Schema.NullOr(Invite),
});

export type TeamOffer = typeof TeamOffer.Type;

export type TeamEntry =
  | {
      readonly type: "sign-up";
      readonly address: string;
      readonly admission: Admission;
      readonly name: string;
      readonly email: string;
      readonly password: string;
    }
  | {
      readonly type: "sign-in";
      readonly address: string;
      readonly email: string;
      readonly password: string;
    }
  | {
      readonly type: "github";
      readonly address: string;
      readonly admission: Admission | null;
    };

export type TeamBridge = {
  team(): Promise<typeof TeamMembership.Encoded | null>;
  refreshTeam(): Promise<typeof TeamMembership.Encoded | null>;
  inspectTeam(addressOrLink: string): Promise<typeof TeamOffer.Encoded>;
  enterTeam(entry: TeamEntry): Promise<typeof TeamMembership.Encoded>;
  cancelTeamEntry(): Promise<void>;
  linkServerToTeam(serverId: string): Promise<Reply>;
  signOutTeam(): Promise<{ readonly ended: boolean }>;
  onTeamChange(listener: (membership: typeof TeamMembership.Encoded | null) => void): () => void;
};

const decodeMembership = Schema.decodeUnknownSync(Schema.NullOr(TeamMembership));
const decodeOffer = Schema.decodeUnknownSync(TeamOffer);

function linkReply(reply: Reply): TeamLink | null {
  const response = decodeResponse(reply);

  if (response.type === "error") throw new Error(response.message);
  if (response.type !== "team-link") throw new Error("Unexpected response from the server");

  return response.link;
}

export const team = {
  membership: async (): Promise<TeamMembership | null> =>
    decodeMembership(await window.chef.team()),
  refresh: async (): Promise<TeamMembership | null> =>
    decodeMembership(await window.chef.refreshTeam()),
  inspect: async (addressOrLink: string): Promise<TeamOffer> =>
    decodeOffer(await window.chef.inspectTeam(addressOrLink)),
  enter: async (entry: TeamEntry): Promise<void> => {
    await window.chef.enterTeam(entry);
  },
  cancelEntry: (): Promise<void> => window.chef.cancelTeamEntry(),
  linkOf: async (serverId: string): Promise<TeamLink | null> =>
    linkReply(await window.chef.requestServer(serverId, { type: "team-link" })),
  link: async (serverId: string): Promise<TeamLink | null> =>
    linkReply(await window.chef.linkServerToTeam(serverId)),
  unlink: async (serverId: string): Promise<TeamLink | null> =>
    linkReply(await window.chef.requestServer(serverId, { type: "unlink-team" })),
  signOut: (): Promise<{ readonly ended: boolean }> => window.chef.signOutTeam(),
  onChange: (listener: (membership: TeamMembership | null) => void): (() => void) =>
    window.chef.onTeamChange((membership) => listener(decodeMembership(membership))),
};
