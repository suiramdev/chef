import { type InstalledSkill, skillContentLimit, skillDescriptionLimit } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import { type ChangeSkills, isSkillName } from "../lib/skills";
import { SkillEditorDialogView, SkillFormView } from "./SkillEditorDialogView";

export function SkillEditorDialog({
  change,
  skill,
  onClose,
}: {
  change: ChangeSkills;
  skill?: InstalledSkill;
  onClose(): void;
}) {
  return (
    <SkillEditorDialogView onClose={onClose}>
      <SkillForm change={change} skill={skill} onDone={onClose} />
    </SkillEditorDialogView>
  );
}

type Problem = { field: "name" | "description" | "form"; message: string };

function SkillForm({
  change,
  skill,
  onDone,
}: {
  change: ChangeSkills;
  skill?: InstalledSkill;
  onDone(): void;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  const descriptionInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(skill !== undefined);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const trimmedName = name.trim();

  useEffect(() => {
    if (!skill) return;
    let current = true;

    desktop.readSkill({ name: skill.name }).then(
      (document) => {
        if (!current) return;
        setDescription(document.description);
        setContent(document.content);
        setLoading(false);
      },
      (cause: unknown) => {
        if (!current) return;
        setProblem({ field: "form", message: userMessage(cause) });
        setLoading(false);
      },
    );

    return () => {
      current = false;
    };
  }, [skill]);

  useEffect(() => {
    if (problem?.field === "name") nameInput.current?.focus();
    if (problem?.field === "description") descriptionInput.current?.focus();
  }, [problem]);

  function validate(): Problem | undefined {
    if (!skill && trimmedName.length === 0)
      return { field: "name", message: "Give the skill a name." };

    if (!skill && !isSkillName(trimmedName))
      return {
        field: "name",
        message: "Start with a letter or number, then use letters, numbers, - _ . or :",
      };

    if (description.trim().length === 0)
      return {
        field: "description",
        message: "Describe when agents should use this skill.",
      };

    return undefined;
  }

  async function submit() {
    if (pending || loading) return;
    const invalid = validate();

    if (invalid) {
      setProblem(invalid);

      return;
    }

    setPending(true);
    setProblem(undefined);

    try {
      await change({
        type: skill ? "update-skill" : "create-skill",
        name: skill?.name ?? trimmedName,
        description: description.trim(),
        content,
      });
    } catch (failure) {
      setProblem({
        field: failure instanceof RequestError && failure.field === "name" ? "name" : "form",
        message: userMessage(failure),
      });

      setPending(false);

      return;
    }

    onDone();
    toast.success(skill ? `${skill.name} saved` : `${trimmedName} created`);
  }

  return (
    <SkillFormView
      skill={skill?.name}
      directory={skill?.directory}
      nameInput={nameInput}
      name={name}
      nameLimit={128}
      nameProblem={problem?.field === "name" ? problem.message : undefined}
      onNameChange={(next) => {
        setName(next);

        if (problem?.field === "name") setProblem(undefined);
      }}
      descriptionInput={descriptionInput}
      description={description}
      descriptionLimit={skillDescriptionLimit}
      descriptionProblem={problem?.field === "description" ? problem.message : undefined}
      onDescriptionChange={(next) => {
        setDescription(next);

        if (problem?.field === "description") setProblem(undefined);
      }}
      content={content}
      contentLimit={skillContentLimit}
      onContentChange={setContent}
      loading={loading}
      pending={pending}
      error={problem?.field === "form" ? problem.message : undefined}
      onCancel={onDone}
      onSubmit={() => void submit()}
    />
  );
}
