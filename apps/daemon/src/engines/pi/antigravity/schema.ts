import { Option, Schema } from "effect";

const kept = [
  "description",
  "format",
  "pattern",
  "nullable",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
] as const;

const Node = Schema.Record(Schema.String, Schema.Json);

type Node = typeof Node.Type;

const decodeNode = Schema.decodeUnknownOption(Node);

const decodeNodes = Schema.decodeUnknownOption(Schema.Array(Schema.Json));

const decodeText = Schema.decodeUnknownOption(Schema.String);

const decodeTexts = Schema.decodeUnknownOption(Schema.Array(Schema.String));

export interface GoogleSchema {
  readonly [key: string]:
    | Schema.Json
    | GoogleSchema
    | ReadonlyArray<GoogleSchema>
    | Properties
    | undefined;
}

interface Properties {
  readonly [name: string]: GoogleSchema;
}

function typed(type: Schema.Json | undefined): GoogleSchema {
  const single = decodeText(type);

  if (Option.isSome(single)) return { type: single.value.toUpperCase() };

  const several = Option.getOrElse(decodeTexts(type), () => []);
  const named = several.filter((name) => name !== "null");
  const nullable = named.length < several.length ? { nullable: true } : undefined;
  const [first, ...rest] = named;

  if (first === undefined) return {};

  return rest.length === 0
    ? { type: first.toUpperCase(), ...nullable }
    : { anyOf: named.map((name) => ({ type: name.toUpperCase() })), ...nullable };
}

function allowed(node: Node): GoogleSchema {
  const values = Option.orElse(
    Option.map(decodeText(node.const), (constant) => [constant]),
    () => decodeTexts(node.enum),
  );

  return Option.match(values, { onNone: () => ({}), onSome: (allowed) => ({ enum: allowed }) });
}

function nested(node: Node): GoogleSchema {
  const properties = Option.getOrUndefined(decodeNode(node.properties));
  const required = Option.getOrUndefined(decodeTexts(node.required))?.filter(
    (name) => properties !== undefined && Object.hasOwn(properties, name),
  );

  const choices = Option.getOrUndefined(decodeNodes(node.anyOf ?? node.oneOf));

  return {
    properties:
      properties &&
      Object.fromEntries(
        Object.entries(properties).map(([name, value]) => [name, googleSchema(value)]),
      ),
    required: required?.length ? required : undefined,
    items: Option.isSome(decodeNode(node.items)) ? googleSchema(node.items) : undefined,
    anyOf: choices?.map((choice) => googleSchema(choice)) ?? typed(node.type).anyOf,
  };
}

export function googleSchema(schema: Schema.Json | undefined): GoogleSchema {
  const node = Option.getOrUndefined(decodeNode(schema));

  if (!node) return {};

  const plain = Object.fromEntries(
    kept.flatMap((key) => (node[key] === undefined ? [] : [[key, node[key]]])),
  );

  return { ...plain, ...typed(node.type), ...allowed(node), ...nested(node) };
}
