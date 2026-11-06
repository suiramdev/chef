import { HarnessId, type Machine } from "@chef/domain";
import {
  type Capabilities,
  type CommandScope,
  type HelloReply,
  protocolVersion,
  requestPayloadLimit,
} from "@chef/protocol";

import packageJson from "../package.json" with { type: "json" };
import { EngineRegistry } from "./engines/EngineRegistry";

export const daemonVersion = packageJson.version;

export function capabilities(tcpListening: boolean): Capabilities {
  const engines = HarnessId.literals.filter((harness) => EngineRegistry.find(harness) !== null);

  return {
    ...Object.fromEntries(engines.map((harness) => [`engine:${harness}`, true])),
    hello: true,
    "command-scopes": true,
    "thread-replay": true,
    "terminal-replay": true,
    "agent-account-login": true,
    "request-payload-limit": requestPayloadLimit,
    "tcp-listener": tcpListening,
    "ws-ticket": tcpListening,
    pairing: true,
    "listener-control": true,
  };
}

export function helloReply(
  id: string,
  machine: Machine,
  tcpListening: boolean,
  scopes: ReadonlyArray<CommandScope>,
  environment: NodeJS.ProcessEnv,
): HelloReply {
  return {
    id,
    type: "hello",
    protocolVersion,
    daemonVersion,
    environmentId: machine.id,
    machine,
    capabilities: capabilities(tcpListening),
    managed: environment.CHEF_DAEMON_MANAGED === "1",
    scopes,
  };
}
