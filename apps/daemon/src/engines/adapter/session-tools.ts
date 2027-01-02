import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import type { AgentTask } from "@chef/domain";
import { Schema } from "effect";

import type { AgentCredentials } from "../../agents/credentials";
import type { ResultReply } from "../../agents/request";
import type { PluginTool } from "../../plugins/daemon-parts";
import type { EngineEvent, OpenSessionInput } from "../engine";
import { agentTools, ruleProposalTool, ruleTool } from "./tools/agent-tools";
import {
  type ChefBridge,
  effortTool,
  type InterfaceCalls,
  messageTool,
  questionTool,
  referenceTool,
  resultTool,
  showTool,
  silentTurnRefusal,
  tasksTool,
  verdict,
} from "./tools/chef-tools";
import { credentialTools } from "./tools/credential-tools";
import {
  agentMessageTool,
  collaboratorTool,
  missionMessageTool,
  missionTool,
  ownerTools,
} from "./tools/mission-tools";
import { subagentTool } from "./tools/subagent-tool";
import type { ChefTool, ToolResult } from "./tools/tool";

const outputLimit = 50_000;

export interface SessionToolHost {
  readonly bridge: ChefBridge;
  readonly messaging: boolean;
  readonly cwd: string;
  readonly send: (text: string, callId: string, workDone?: boolean) => string | undefined;
  readonly updateTasks: (tasks: ReadonlyArray<AgentTask>) => string | undefined;
  readonly silent: () => boolean;
  readonly emit: (event: EngineEvent) => void;
  readonly submit: (value: Schema.Json) => ResultReply | undefined;
  readonly runsCommands: () => boolean;
}

const interfaceCalls = (limit: number, host: SessionToolHost): InterfaceCalls => {
  let shown = 0;

  return {
    refusal: () => (host.silent() ? silentTurnRefusal : undefined),
    show: (callId, title, program) => {
      if (shown >= limit) return false;

      shown += 1;
      host.emit({
        type: "interface.shown",
        interfaceId: randomUUID(),
        callId,
        title,
        program,
      });

      return true;
    },
    withdraw: () => undefined,
  };
};

const decodeCommand = Schema.decodeUnknownSync(Schema.Struct({ command: Schema.NonEmptyString }));

const commandTool = (credentials: AgentCredentials, cwd: string): ChefTool => ({
  name: "run_with_credentials",
  label: "Run with credentials",
  description:
    "Run one shell command that uses saved credentials. Name each one as a variable, like $STRIPE_API_KEY: Chef sets it for this command only and hides its value in the output. Use your own shell tool for every other command.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["command"],
    properties: { command: { type: "string", description: "The shell command." } },
  },
  execute: async (_callId, params, signal) => {
    const { command } = decodeCommand(params);
    const [environment, redactor] = await Promise.all([
      credentials.environment(command),
      credentials.redactor(),
    ]);

    const child = spawn(command, {
      cwd,
      shell: true,
      signal,
      env: { ...process.env, ...environment },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    const keep = (data: Buffer) => {
      output = (output + data.toString("utf8")).slice(-outputLimit);
    };

    child.stdout.on("data", keep);
    child.stderr.on("data", keep);

    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });

    return {
      content: [{ type: "text", text: `${redactor.text(output)}\n(exit code ${code ?? "none"})` }],
      isError: code !== 0,
    };
  },
});

const pluginTool = ({
  plugin,
  name,
  label,
  description,
  parameters,
  run,
}: PluginTool): ChefTool => ({
  name,
  label: label ?? `${plugin}: ${name}`,
  description,
  parameters,
  execute: async (_callId, params, signal) =>
    run(params, signal).then(
      (text): ToolResult => ({ content: [{ type: "text", text }] }),
      (cause: unknown): ToolResult => ({
        content: [{ type: "text", text: cause instanceof Error ? cause.message : String(cause) }],
        isError: true,
      }),
    ),
});

const approved = (tool: ChefTool): ChefTool => ({ ...tool, approved: true });

export function sessionTools(input: OpenSessionInput, host: SessionToolHost): ChefTool[] {
  const full = input.tools === undefined && input.schema === undefined;
  const credentials = full ? input.credentials : undefined;
  const [listAgents, ...changeAgents] =
    input.agentManager && full ? agentTools(input.agentManager) : [];

  const own = [
    ...[
      ...(input.tools === undefined ? [questionTool(host.bridge)] : []),
      ...(credentials
        ? credentialTools(credentials, {
            ask: host.bridge.ask,
            interrupted: (decision, abort) => {
              verdict(host.bridge, decision, abort);
            },
          })
        : []),
      ...(host.messaging ? [messageTool({ send: host.send })] : []),
      ...(input.interfaces
        ? [
            referenceTool(input.interfaces),
            showTool(input.interfaces, interfaceCalls(input.interfaces.limit, host)),
          ]
        : []),
      ...(input.effortControl ? [effortTool(input.effortControl)] : []),
      ...(full ? [tasksTool(host.updateTasks)] : []),
      ...(listAgents ? [listAgents] : []),
      ...(input.ruleProposals && full ? [ruleProposalTool(input.ruleProposals)] : []),
      ...(input.collaborators && full ? [collaboratorTool(input.collaborators)] : []),
      ...(input.subagents && full ? [subagentTool(input.subagents)] : []),
      ...(input.schema ? [resultTool(input.schema, host.submit)] : []),
    ].map(approved),
    ...changeAgents,
    ...(input.missions && full ? [missionTool(input.missions), ...ownerTools(input.missions)] : []),
    ...(input.rules && full ? [ruleTool(input.rules)] : []),
    ...(input.messages && full
      ? [agentMessageTool(input.messages), missionMessageTool(input.messages)]
      : []),
    ...(credentials ? [commandTool(credentials, host.cwd)] : []),
  ];

  const names = new Set(own.map(({ name }) => name));
  const plugins = full ? (input.runtime.runtime.options.plugins?.agentTools() ?? []) : [];

  return [...own, ...plugins.filter(({ name }) => !names.has(name)).map(pluginTool)];
}
