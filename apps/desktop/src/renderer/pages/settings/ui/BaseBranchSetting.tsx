import type { Repository } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useRepositoryBranchesStore } from "../../../shared/model";
import { BaseBranchSettingView } from "./BaseBranchSettingView";

export function BaseBranchSetting({
  projectId,
  repository,
}: {
  projectId: string;
  repository: Repository;
}) {
  const entry = useRepositoryBranchesStore((state) => state.repositories[repository.id]);
  const load = useRepositoryBranchesStore((state) => state.load);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    load(projectId, repository);
  }, [projectId, repository.id, repository.repositoryPath]);

  async function change(branch: string | null) {
    if (branch === repository.baseBranch || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);

    try {
      await desktop.request({
        type: "set-repository-base-branch",
        projectId,
        repositoryId: repository.id,
        branch,
      });
    } catch (cause) {
      toast.error(`Couldn't change the base branch of ${repository.name}`, {
        description: userMessage(cause),
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <BaseBranchSettingView
      repositoryName={repository.name}
      branches={entry?.listed?.branches ?? []}
      gitDefault={entry?.listed?.defaultBranch ?? null}
      baseBranch={repository.baseBranch}
      unavailable={entry?.listed ? undefined : entry?.error}
      disabled={saving || !entry?.listed}
      onChange={(branch) => void change(branch)}
    />
  );
}
