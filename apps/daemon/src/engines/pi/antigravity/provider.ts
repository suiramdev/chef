import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

import { login, refresh, requestKey } from "./auth";
import { endpoints } from "./client";
import { pickerModels } from "./models";
import { antigravityFetch } from "./request";

export const antigravityProviderId = "antigravity";

export async function antigravityProvider(): Promise<ProviderConfig> {
  const { googleGenerativeAIApi } =
    await import("@earendil-works/pi-ai/api/google-generative-ai.lazy");

  const google = googleGenerativeAIApi();

  return {
    name: "Antigravity",
    baseUrl: endpoints[0],
    api: "google-generative-ai",
    models: pickerModels(),
    oauth: {
      name: "Google account (Antigravity)",
      isSubscription: true,
      login,
      refreshToken: refresh,
      getApiKey: requestKey,
    },
    streamSimple: (model, context, options) =>
      google.streamSimple(model, context, {
        ...options,
        fetch: antigravityFetch(model, options),
      }),
  };
}
