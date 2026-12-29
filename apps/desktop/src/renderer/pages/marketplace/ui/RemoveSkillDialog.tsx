import type { InstalledSkill } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import type { ChangeSkills } from "../lib/skills";
import { RemoveSkillDialogView } from "./RemoveSkillDialogView";

export function RemoveSkillDialog({
  open,
  onOpenChange,
  skill,
  change,
  onRemoved,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  skill: InstalledSkill;
  change: ChangeSkills;
  onRemoved?(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const fromSkillsSh = skill.source.type === "skills.sh";

  async function remove() {
    setPending(true);
    setError(undefined);

    try {
      await change({ type: fromSkillsSh ? "remove-skill" : "delete-skill", name: skill.name });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    }

    onOpenChange(false);
    toast.success(`${skill.name} ${fromSkillsSh ? "removed" : "deleted"}`);
    onRemoved?.();
  }

  return (
    <RemoveSkillDialogView
      name={skill.name}
      directory={skill.directory}
      fromSkillsSh={fromSkillsSh}
      pending={pending}
      error={error}
      open={open}
      onOpenChange={onOpenChange}
      onRemove={() => void remove()}
    />
  );
}
