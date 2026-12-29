import { Command } from "@chef/protocol";
import { Schema } from "effect";

import { commandAllowed, type ConnectionAccess } from "../remote/access";
import type { CheckArguments } from "./overrides";

const isCommand = Schema.is(Command);

const isConnection = (value: unknown): value is ConnectionAccess =>
  typeof value === "object" && value !== null && "transport" in value && "scopes" in value;

const typeOf = (value: unknown): unknown => Object(value).type;

export const checkCommand: CheckArguments = ([, exchange, given], [, , passed]) => {
  const connection: unknown = Object(exchange).connection;

  if (!isConnection(connection) || typeof typeOf(given) !== "string") return;
  if (!isCommand(passed)) throw new Error("It passed on a command Chef can't read.");

  if (!commandAllowed(connection, passed))
    throw new Error(`This device isn't allowed to run ${passed.type}.`);
};
