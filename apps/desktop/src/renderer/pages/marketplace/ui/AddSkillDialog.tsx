import { useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import { type ChangeSkills, isSkillsSource } from "../lib/skills";
import { AddSkillDialogView, type SkillOrigin } from "./AddSkillDialogView";

const invalidSource = {
  source: "Enter a repository like owner/repo, owner/repo@skill, or a Git URL.",
  folder: "Enter the full path to a folder.",
} as const;

export function AddSkillDialog({
  origin,
  change,
  onClose,
}: {
  origin: SkillOrigin;
  change: ChangeSkills;
  onClose(): void;
}) {
  const [pending, setPending] = useState(false);
  const [source, setSource] = useState("");
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<string>();
  const trimmed = source.trim();

  function edit(next: string) {
    setSource(next);
    setInvalid(undefined);
  }

  async function submit() {
    if (pending) return;

    if (trimmed.length === 0 || (origin === "source" && !isSkillsSource(trimmed))) {
      setInvalid(invalidSource[origin]);

      return;
    }

    setPending(true);
    setInvalid(undefined);
    setError(undefined);

    try {
      await change(
        origin === "source"
          ? { type: "install-skill", source: trimmed }
          : { type: "add-skill-folder", path: trimmed },
      );
    } catch (failure) {
      const message = userMessage(failure);

      if (origin === "folder" && failure instanceof RequestError && failure.field === "source")
        setInvalid(message);
      else setError(message);

      setPending(false);

      return;
    }

    setPending(false);
    onClose();
    toast.success(`Added from ${trimmed}`);
  }

  return (
    <AddSkillDialogView
      origin={origin}
      source={source}
      invalid={invalid}
      error={error}
      pending={pending}
      onSourceChange={edit}
      onChoose={() =>
        void desktop.chooseDirectory().then((path) => {
          if (path === null) return;
          edit(path);
        })
      }
      onSubmit={() => void submit()}
      onClose={onClose}
    />
  );
}
