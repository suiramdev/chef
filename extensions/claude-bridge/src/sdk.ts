import type * as ClaudeAgentSdk from "@anthropic-ai/claude-agent-sdk";

export type ClaudeSdk = typeof ClaudeAgentSdk;

const sdkVariables = ["NoDefaultCurrentDirectoryInExePath", "CLAUDE_AGENT_SDK_VERSION"] as const;

const environment = () => sdkVariables.map((key) => [key, process.env[key]] as const);

function restore(saved: ReturnType<typeof environment>): void {
  for (const [key, value] of saved)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
}

let loading: Promise<ClaudeSdk> | undefined;

export function claudeSdk(): Promise<ClaudeSdk> {
  if (loading) return loading;

  const saved = environment();

  loading = import("@anthropic-ai/claude-agent-sdk").finally(() => restore(saved));

  return loading;
}

export function claudeQuery(
  sdk: ClaudeSdk,
  parameters: Parameters<ClaudeSdk["query"]>[0],
): ReturnType<ClaudeSdk["query"]> {
  const saved = environment();

  try {
    return sdk.query(parameters);
  } finally {
    restore(saved);
  }
}
