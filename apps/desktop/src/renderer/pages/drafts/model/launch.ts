import type { Draft } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";

export const unwrittenDraftMessage = "Write the draft before launching it.";

export function isLaunchable(body: string) {
  return body.trim() !== "";
}

export function useLaunchDraft() {
  const navigate = useNavigate();
  const { refresh } = useDesktopState();

  return async (draft: Pick<Draft, "id" | "projectId">) => {
    await refresh();
    await navigate({
      to: "/",
      search: { projectId: draft.projectId },
      state: { newMissionDraftId: draft.id },
    });
  };
}
