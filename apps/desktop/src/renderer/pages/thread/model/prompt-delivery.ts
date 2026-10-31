import type { PromptDelivery } from "@chef/domain";

export function promptDelivery(
  active: boolean,
  busyDelivery: PromptDelivery,
  canSteer: boolean,
): PromptDelivery | undefined {
  if (!active) return undefined;

  return busyDelivery === "steer" && canSteer ? "steer" : "queue";
}
