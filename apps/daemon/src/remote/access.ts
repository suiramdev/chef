import {
  CommandScope,
  commandScopes,
  pushScopes,
  type ClientKind,
  type Command,
  type CommandRequirement,
  type Push,
} from "@chef/protocol";

export type MemberIdentity = {
  readonly kind: "member";
  readonly teamId: string;
  readonly memberId: string;
  readonly expiresAt: number;
};

export type ConnectionAccess = {
  readonly transport: "unix" | "tcp";
  readonly scopes: ReadonlyArray<CommandScope>;
  readonly deviceId: string | null;
  readonly member: MemberIdentity | null;
  readonly ip: string | null;
  pairingId: string | null;
  client: { readonly kind: ClientKind; readonly version: string } | null;
};

export type RemoteIdentity =
  | { readonly kind: "token"; readonly scopes: ReadonlyArray<CommandScope> }
  | {
      readonly kind: "device";
      readonly deviceId: string;
      readonly scopes: ReadonlyArray<CommandScope>;
    }
  | MemberIdentity
  | { readonly kind: "pairing"; readonly pairingId: string };

export function connectionAccess(identity: RemoteIdentity, ip: string | null): ConnectionAccess {
  return {
    ip,
    transport: "tcp",
    scopes: identity.kind === "pairing" || identity.kind === "member" ? [] : identity.scopes,
    deviceId: identity.kind === "device" ? identity.deviceId : null,
    member: identity.kind === "member" ? identity : null,
    pairingId: identity.kind === "pairing" ? identity.pairingId : null,
    client: null,
  };
}

export function granted(access: ConnectionAccess, requirement: CommandRequirement): boolean {
  if (requirement === "pairing") return access.pairingId !== null;

  return access.scopes.includes("admin") || access.scopes.includes(requirement);
}

export function commandAllowed(access: ConnectionAccess, command: Command): boolean {
  return granted(access, commandScopes[command.type]);
}

export function pushAllowed(access: ConnectionAccess, push: Push): boolean {
  if (access.transport === "tcp" && access.client === null) return false;

  return granted(access, pushScopes[push.type]);
}
