import type { Repository } from "@chef/domain";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { WorktreeSetupSettingView } from "./WorktreeSetupSettingView";

export function WorktreeSetupSetting({
  projectId,
  repository,
}: {
  projectId: string;
  repository: Repository;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const savingRef = useRef(false);
  const files = repository.worktreeSetup?.files.join("\n") ?? "";
  const command = repository.worktreeSetup?.command ?? "";

  async function save(next: { files: ReadonlyArray<string>; command: string }) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(undefined);

    try {
      await desktop.request({
        type: "set-repository-worktree-setup",
        projectId,
        repositoryId: repository.id,
        setup:
          next.files.length === 0 && !next.command
            ? null
            : { files: next.files, command: next.command || null },
      });

      toast.success(`Saved the new worktrees of ${repository.name}`);
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <WorktreeSetupSettingView
      key={`${files}\n\n${command}`}
      repositoryName={repository.name}
      files={files}
      command={command}
      saving={saving}
      error={error}
      onSave={(next) => void save(next)}
    />
  );
}
