import {
  CommandScope,
  commandScopes,
  pushScopes,
  type ClientKind,
  type Command,
  type CommandRequirement,
  type Push,
} from "@chef/protocol";

export type ConnectionAccess = {
  readonly transport: "unix" | "tcp";
  readonly scopes: ReadonlyArray<CommandScope>;
  readonly deviceId: string | null;
  readonly ip: string | null;
  readonly owner?: boolean;
  pairingId: string | null;
  client: { readonly kind: ClientKind; readonly version: string } | null;
  accepts?: ReadonlySet<string>;
};

export type RemoteIdentity =
  | { readonly kind: "token"; readonly scopes: ReadonlyArray<CommandScope> }
  | {
      readonly kind: "device";
      readonly deviceId: string;
      readonly scopes: ReadonlyArray<CommandScope>;
    }
  | { readonly kind: "pairing"; readonly pairingId: string };

export function connectionAccess(identity: RemoteIdentity, ip: string | null): ConnectionAccess {
  return {
    ip,
    transport: "tcp",
    owner: identity.kind === "token" || identity.kind === "device",
    scopes: identity.kind === "pairing" ? [] : identity.scopes,
    deviceId: identity.kind === "device" ? identity.deviceId : null,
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

export function pluginCallAllowed(access: ConnectionAccess, requirement: CommandScope): boolean {
  return access.owner === true && granted(access, requirement);
}

export function pushAllowed(access: ConnectionAccess, push: Push): boolean {
  if (access.transport === "tcp" && access.client === null) return false;

  if (
    (push.type === "plugin-event" || push.type === "plugins-changed") &&
    !(access.owner && access.accepts?.has(push.type))
  )
    return false;

  return granted(access, pushScopes[push.type]);
}
