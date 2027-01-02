"use dom";

import { stillOf } from "@chef/avatars";
import type { AgentAvatarId } from "@chef/domain";
import { useEffect } from "react";

export default function AvatarStudioDom({
  avatars,
  onStills,
}: {
  readonly avatars: ReadonlyArray<AgentAvatarId>;
  readonly onStills: (stills: Record<string, string>) => Promise<void>;
  readonly dom?: import("expo/dom").DOMProps;
}) {
  useEffect(() => {
    const made: Record<string, string> = {};

    for (const avatar of avatars) {
      const still = stillOf(avatar, "large");

      if (still) made[avatar] = still;
    }

    if (Object.keys(made).length > 0) void onStills(made);
  }, [avatars, onStills]);

  return null;
}
