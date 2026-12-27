import { type Command, commandScopes, decodeCommand } from "@chef/protocol";
import { Option, Schema } from "effect";

export const pluginPagesPrototype = process.env.EXPO_PUBLIC_CHEF_PLUGIN_PAGES === "1";

const messageLimit = 256 * 1024;

const Text = (limit: number) => Schema.String.check(Schema.isMaxLength(limit));
const Id = Schema.Int;

const Destination = Schema.Union([
  Schema.Struct({ type: Schema.Literal("mission"), missionId: Text(200) }),
  Schema.Struct({ type: Schema.Literal("new-mission") }),
  Schema.Struct({
    type: Schema.Literal("page"),
    id: Text(100),
    path: Schema.optional(Text(1000)),
  }),
]);

const FromPlugin = Schema.Union([
  Schema.Struct({ type: Schema.Literal("ready") }),
  Schema.Struct({
    type: Schema.Literal("shown"),
    title: Schema.optional(Text(200)),
    pages: Schema.Array(Schema.Struct({ id: Text(100), title: Text(200) })),
    tools: Schema.Array(Text(200)),
    tabs: Schema.Array(Text(200)),
    missing: Schema.Array(Text(500)),
    shellMs: Schema.Number,
    pluginMs: Schema.Number,
  }),
  Schema.Struct({ type: Schema.Literal("failed"), message: Schema.String }),
  Schema.Struct({ type: Schema.Literal("height"), height: Schema.Number }),
  Schema.Struct({ type: Schema.Literal("open"), destination: Destination }),
  Schema.Struct({ type: Schema.Literal("open-url"), url: Text(2000) }),
  Schema.Struct({ type: Schema.Literal("request"), id: Id, command: Schema.Unknown }),
  Schema.Struct({
    type: Schema.Literal("call"),
    id: Id,
    method: Text(256),
    input: Schema.String,
  }),
]);

export type FromPlugin = typeof FromPlugin.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(FromPlugin));

export const fromPlugin = (message: string): FromPlugin | null =>
  message.length > messageLimit ? null : Option.getOrNull(decode(message));

const refused: ReadonlySet<Command["type"]> = new Set(["hello", "call-plugin"]);

export function allowedCommand(value: unknown): Command {
  const command = decodeCommand(value);

  if (commandScopes[command.type] !== "read" || refused.has(command.type))
    throw new Error(
      `On the phone, a plug-in’s page can’t run ${command.type}. Do it in the plug-in’s daemon part.`,
    );

  return command;
}

const isolated = (part: string) => part.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-");

export const pluginOrigin = (serverKey: string, pluginId: string) =>
  `https://${isolated(pluginId)}.${isolated(serverKey)}.chef-plugin.invalid/`;
