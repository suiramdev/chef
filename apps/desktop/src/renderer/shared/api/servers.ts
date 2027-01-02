import { CommandScope } from "@chef/protocol";
import { Schema } from "effect";

export const localServerId = "local";

export const ServerStatus = Schema.Literals([
  "connected",
  "connecting",
  "offline",
  "incompatible",
  "refused",
  "off",
]);

export type ServerStatus = typeof ServerStatus.Type;

export const serverStatusLabels: Record<ServerStatus, string> = {
  connected: "Connected",
  connecting: "Connecting…",
  offline: "Offline",
  incompatible: "Can't connect",
  refused: "No access",
  off: "Turned off",
};

export const ServerInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  address: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  status: ServerStatus,
  detail: Schema.NullOr(Schema.String),
  daemonVersion: Schema.NullOr(Schema.String),
  protocolVersion: Schema.NullOr(Schema.Number),
  outdated: Schema.Boolean,
  admin: Schema.Boolean,
});

export type ServerInfo = typeof ServerInfo.Type;

export const ServerPreview = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("found"),
    url: Schema.String,
    name: Schema.String,
    machineName: Schema.String,
    platform: Schema.String,
    scopes: Schema.Array(CommandScope),
    known: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("refused"),
    field: Schema.Literals(["code", "address"]),
    message: Schema.String,
  }),
]);

export type ServerPreview = typeof ServerPreview.Type;

export const decodeServerPreview = Schema.decodeUnknownSync(ServerPreview);
export const decodeServers = Schema.decodeUnknownSync(Schema.Array(ServerInfo));
export const decodeServer = Schema.decodeUnknownSync(ServerInfo);

const guid = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const bareId = new RegExp(`^${guid}$`);
const qualifiedId = new RegExp(`^([0-9a-f]{8})~(${guid})$`);

const rendererMinted = new Set(["requestId", "rephraseId"]);

export const ScopedId = Schema.String.check(
  Schema.isPattern(new RegExp(`^(?:[0-9a-f]{8}~)?${guid}$`)),
);

export function serverOf(id: string): string {
  return qualifiedId.exec(id)?.[1] ?? localServerId;
}

const remoteServerId = /^[0-9a-f]{8}$/;

export const isServerId = (id: string): boolean => id === localServerId || remoteServerId.test(id);

export const idThere = (id: string): string => qualifiedId.exec(id)?.[2] ?? id;

export const idHere = (serverId: string, id: string): string =>
  serverId !== localServerId && bareId.test(id) ? `${serverId}~${id}` : id;

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

const isBareId = Schema.is(Schema.String.check(Schema.isPattern(bareId)));
const isQualifiedId = Schema.is(Schema.String.check(Schema.isPattern(qualifiedId)));

function qualifies(key: string): boolean {
  return (key === "id" || key.endsWith("Id") || key.endsWith("Ids")) && !rendererMinted.has(key);
}

function qualifyId(serverId: string, item: Json): Json {
  if (Array.isArray(item)) return item.map((entry: Json) => qualifyId(serverId, entry));

  return isBareId(item) ? idHere(serverId, item) : item;
}

export function qualify<Value>(serverId: string, value: Value): Value {
  if (serverId === localServerId) return value;

  // SAFETY: a remote server's UUIDs under id, …Id and …Ids keys become `<server>~<uuid>` so two servers' ids never collide; only string values change, so the value keeps its type.
  return JSON.parse(JSON.stringify(value), (key: string, item: Json) =>
    qualifies(key) ? qualifyId(serverId, item) : item,
  ) as Value;
}

export class ServersMixed extends Error {}

export function unqualify<Value>(value: Value): { serverId: string; value: Value } {
  let serverId: string | undefined;

  const stripped = JSON.parse(JSON.stringify(value), (_key: string, item: Json) => {
    if (!isQualifiedId(item)) return item;
    const [, server = "", id = ""] = qualifiedId.exec(item) ?? [];

    if (serverId !== undefined && serverId !== server)
      throw new ServersMixed("A request can't reach two servers at once.");

    serverId = server;

    return id;
  });

  // SAFETY: a request reaches the server its qualified ids name, unwrapped; only string values change, so the value keeps its type.
  return { serverId: serverId ?? localServerId, value: stripped as Value };
}
