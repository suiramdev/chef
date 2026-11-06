import { isSystemOneModelProvider, type AgentAccountProvider } from "@chef/domain";
import type { CredentialInfo } from "@earendil-works/pi-ai";

import type { PiAccountRuntime } from "./PiRuntime";

interface ProviderAuthStatus {
  readonly configured: boolean;
  readonly source?: string;
  readonly label?: string;
}

// SAFETY: only Pi's non-secret labels reach this text: a variable name, a file name or the kind of stored credential, never a value.
function sourceLabel(
  status: ProviderAuthStatus,
  stored: CredentialInfo["type"] | undefined,
): string | null {
  if (stored === "oauth") return "Signed in";
  if (stored === "api_key") return "API key saved in Chef";
  if (!status.configured) return null;

  switch (status.source) {
    case "environment":
      return status.label ? `From ${status.label}` : "From the environment";
    case "models_json_key":
      return "From models.json";
    case "models_json_command":
      return "From a models.json command";
    case "runtime":
      return "Set for this session";
    default:
      return status.label ?? "Configured";
  }
}

// SAFETY: reread offline before listing so models.json edits and new credentials show without restarting the daemon.
export async function piProviders(pi: PiAccountRuntime): Promise<AgentAccountProvider[]> {
  const runtime = await pi.models();

  await runtime.refresh({ allowNetwork: false });
  const stored = new Map(
    (await runtime.listCredentials()).map(({ providerId, type }) => [providerId, type]),
  );

  return (
    runtime
      .getProviders()
      // SAFETY: a provider is configurable here when it exposes chat models or, for a system one-model provider, classifier models; this lets Chef surface TypeSafe's Jev in Provider settings and configure it through the same credential flow, even though it has no chat models.
      .filter(
        (provider) =>
          runtime.getModels(provider.id).length > 0 ||
          (isSystemOneModelProvider(provider.id) &&
            runtime.getModelsOfType("classifier", provider.id).length > 0),
      )
      .map((provider): AgentAccountProvider => {
        const status = runtime.getProviderAuthStatus(provider.id);
        const storedType = stored.get(provider.id);
        const oauth = provider.auth.oauth;

        return {
          id: provider.id,
          name: provider.name,
          oauth: oauth !== undefined,
          oauthLabel: oauth?.loginLabel ?? null,
          apiKey: provider.auth.apiKey?.login !== undefined,
          configured: status.configured,
          authType:
            storedType ??
            (status.configured ? (runtime.isUsingOAuth(provider.id) ? "oauth" : "api_key") : null),
          source: sourceLabel(status, storedType),
          signedIn: storedType !== undefined,
        };
      })
      .toSorted(
        (left, right) =>
          Number(right.configured) - Number(left.configured) || left.name.localeCompare(right.name),
      )
  );
}
