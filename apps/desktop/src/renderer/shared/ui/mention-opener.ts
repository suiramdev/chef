import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { payloadOf } from "@chef/client-runtime/mentions";
import type { FileReference } from "@chef/domain";
import type { ComposerMentionOpener } from "@chef/ui/components/composer";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { useDesktopState } from "../api";

export type FileOpener = (file: FileReference) => (() => void) | undefined;

export function useMentionOpener({
  attachmentOpener,
  fileOpener,
}: {
  attachmentOpener(attachmentKey: string): (() => void) | undefined;
  fileOpener: FileOpener | undefined;
}): ComposerMentionOpener {
  const navigate = useNavigate();
  const { view, server } = useDesktopState();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const local = server === null;

  return useCallback(
    (mention) => {
      const { target, attachmentKey } = payloadOf(mention);

      if (target.type === "attachment")
        return attachmentKey === undefined ? undefined : attachmentOpener(attachmentKey);

      if (target.type === "file") return fileOpener?.(target);

      if (target.type === "forge-item")
        return () =>
          void navigate({ to: "/contributions/$itemId", params: { itemId: forgeItemId(target) } });

      if (target.type === "mission") {
        const { missionId } = target;

        return snapshot?.missions.some((mission) => mission.id === missionId)
          ? () => void navigate({ to: "/missions/$missionId", params: { missionId } })
          : undefined;
      }

      if (!local) return undefined;

      if (target.type === "bot") {
        const { botId } = target;

        return snapshot?.bots.some((bot) => bot.id === botId)
          ? () => void navigate({ to: "/agents/$agentId", params: { agentId: botId } })
          : undefined;
      }

      if (target.type === "project") {
        const { projectId } = target;

        return snapshot?.projects.some((project) => project.id === projectId)
          ? () => void navigate({ to: "/settings/projects/$projectId", params: { projectId } })
          : undefined;
      }

      if (target.type === "skill")
        return () => void navigate({ to: "/marketplace/skills", search: { view: "installed" } });

      if (target.type === "connector") {
        const slug = snapshot?.mcpServers.find((item) => item.name === target.name)?.connector
          ?.slug;

        return () =>
          void (slug === undefined
            ? navigate({ to: "/marketplace/connectors", search: { view: "installed" } })
            : navigate({ to: "/marketplace/connectors/$slug", params: { slug } }));
      }

      return undefined;
    },
    [navigate, snapshot, local, attachmentOpener, fileOpener],
  );
}
