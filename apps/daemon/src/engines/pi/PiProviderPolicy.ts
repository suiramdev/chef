import type { ModelProviderLoginMethod } from "@chef/domain";
import type { ApiKeyAuth, AuthContext, Provider } from "@earendil-works/pi-ai";

export const anthropicProviderId = "anthropic";

export const anthropicMessagesApi = "anthropic-messages";

export const claudeSubscriptionMessage =
  "Chef doesn't use Claude subscriptions. Pi can use Anthropic only with an API key.";

const subscriptionTokenMarker = "sk-ant-oat";
const ambientSubscriptionVariable = "ANTHROPIC_OAUTH_TOKEN";

export class PiProviderPolicyError extends Error {
  readonly field = "account";
  readonly code = "provider-not-allowed";
}

export const isClaudeSubscriptionToken = (value: string | null | undefined): boolean =>
  value?.includes(subscriptionTokenMarker) === true;

// SAFETY: pi-ai's anthropic-messages client presents any key holding a Claude subscription token as Claude Code, whichever provider or models.json entry supplies it, and Pi fills models.json keys and headers from the daemon's environment; so a request whose key or any header carries a subscription token or the ambient ANTHROPIC_OAUTH_TOKEN is refused.
export function carriesClaudeSubscription(
  values: ReadonlyArray<string | null | undefined>,
): boolean {
  const ambient = process.env[ambientSubscriptionVariable]?.trim();

  return values.some(
    (value) =>
      isClaudeSubscriptionToken(value) ||
      (ambient !== undefined && ambient !== "" && value?.includes(ambient) === true),
  );
}

export function assertProviderLoginAllowed(
  providerId: string,
  method: ModelProviderLoginMethod,
): void {
  if (providerId === anthropicProviderId && method === "oauth")
    throw new PiProviderPolicyError(claudeSubscriptionMessage);
}

export function assertCredentialAllowed(credential: { readonly key?: string }): void {
  if (isClaudeSubscriptionToken(credential.key))
    throw new PiProviderPolicyError(claudeSubscriptionMessage);
}

// SAFETY: Pi's Anthropic auth would read ANTHROPIC_OAUTH_TOKEN, or any key holding a Claude subscription token, and then present itself as Claude Code; this context hides both, so only a real API key or gateway token reaches the provider.
function withoutSubscriptionContext(context: AuthContext): AuthContext {
  return {
    env: async (name) => {
      if (name === ambientSubscriptionVariable) return undefined;
      const value = await context.env(name);

      return isClaudeSubscriptionToken(value) ? undefined : value;
    },
    fileExists: (path) => context.fileExists(path),
  };
}

function withoutSubscriptionApiKey(apiKey: ApiKeyAuth): ApiKeyAuth {
  const { login, check } = apiKey;

  return {
    name: apiKey.name,
    login:
      login === undefined
        ? undefined
        : async (interaction) => {
            const credential = await login(interaction);

            assertCredentialAllowed(credential);

            return credential;
          },
    check:
      check === undefined
        ? undefined
        : async (input) =>
            isClaudeSubscriptionToken(input.credential?.key)
              ? undefined
              : check({ ...input, ctx: withoutSubscriptionContext(input.ctx) }),
    resolve: async (input) => {
      if (isClaudeSubscriptionToken(input.credential?.key)) return undefined;
      const result = await apiKey.resolve({ ...input, ctx: withoutSubscriptionContext(input.ctx) });

      return result &&
        (isClaudeSubscriptionToken(result.auth.apiKey) ||
          Object.values(result.auth.headers ?? {}).some(isClaudeSubscriptionToken))
        ? undefined
        : result;
    },
  };
}

// SAFETY: Anthropic forbids third-party clients that present as Claude Code, so Chef's Anthropic provider for Pi keeps only API-key auth: no OAuth sign-in, no stored subscription token, no ambient subscription token.
export function withoutClaudeSubscription(provider: Provider): Provider {
  const apiKey = provider.auth.apiKey;

  if (!apiKey)
    throw new PiProviderPolicyError(
      "Pi's Anthropic provider has no API-key sign-in, so Chef can't offer it.",
    );

  return { ...provider, auth: { apiKey: withoutSubscriptionApiKey(apiKey) } };
}
