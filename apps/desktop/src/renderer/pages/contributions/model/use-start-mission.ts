import { withRepository, type ItemPrompt } from "@chef/client-runtime/forge-item-prompts";
import type { ForgeItemDetail } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";

type StartFrom = (
  prompt: ItemPrompt,
  findings?: { reviewId: string; findingIds: ReadonlyArray<string> },
) => void;

export function useStartMission(detail: ForgeItemDetail): StartFrom | null {
  const navigate = useNavigate();
  const { view } = useDesktopState();
  const { projectId, repositoryId, pullRequest } = detail;
  const project =
    view.status === "ready"
      ? view.snapshot.projects.find((item) => item.id === projectId && item.archivedAt === null)
      : undefined;

  if (!project) return null;

  const branches =
    pullRequest && repositoryId && pullRequest.headRepository === detail.repository
      ? { [repositoryId]: pullRequest.headBranch }
      : undefined;

  const repository =
    project.repositories.length > 1
      ? project.repositories.find((item) => item.id === repositoryId)
      : undefined;

  return (prompt, findings) => {
    const { text, mentions } = repository ? withRepository(prompt, repository) : prompt;

    void navigate({
      to: "/",
      search: { projectId: project.id },
      state: {
        newMissionPrompt: text,
        newMissionMentions: mentions,
        newMissionBranches: branches,
        newMissionFindings: findings,
      },
    });
  };
}
