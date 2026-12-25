import type { ClientIdentity } from "@earendil-works/pi-ai";
import type { GoogleAiUltraClient } from "@earendil-works/pi-ai/providers/google-ai-ultra";

import { daemonVersion } from "../../shared/version";

export const googlePlanProviderId = "google-ai-ultra";

export function googleClient(
  clientId: string | undefined,
  clientSecret: string | undefined,
): GoogleAiUltraClient | undefined {
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

export const chefIdentity: ClientIdentity = {
  userAgent: { custom: `Chef/${daemonVersion}` },
  version: daemonVersion,
  attribution: null,
};

export const googlePlanProvider = async (client: GoogleAiUltraClient) =>
  (await import("@earendil-works/pi-ai/providers/google-ai-ultra")).googleAiUltraProvider(client);
