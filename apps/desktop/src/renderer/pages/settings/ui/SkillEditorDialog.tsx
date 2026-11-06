import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { type InstalledSkill, skillContentLimit, skillDescriptionLimit } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import { type ChangeSkills, isSkillName } from "../lib/skills";
import { CommandError } from "./CommandError";

export function SkillEditorDialog({
  change,
  skill,
}: {
  change: ChangeSkills;
  skill?: InstalledSkill;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setSession((value) => value + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          skill ? (
            <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${skill.name}`} />
          ) : (
            <Button type="button" size="sm" />
          )
        }
      >
        {skill ? (
          "Edit"
        ) : (
          <>
            <IconPlusMedium data-icon="inline-start" aria-hidden="true" />
            New skill
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
        <SkillForm key={session} change={change} skill={skill} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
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
  const id = useId();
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
        message: "Describe when Pi should use this skill.",
      };

    return undefined;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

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

  const disabled = pending || loading;

  return (
    <form
      className="grid gap-4"
      aria-label={skill ? `Edit ${skill.name}` : "New skill"}
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <DialogHeader>
        <DialogTitle>{skill ? `Edit ${skill.name}` : "New skill"}</DialogTitle>
        <DialogDescription>
          {skill
            ? `Saved to ${skill.directory}/SKILL.md.`
            : "Chef writes a SKILL.md that Pi can use in every project."}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {!skill && (
          <Field data-invalid={problem?.field === "name" || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              ref={nameInput}
              id={`${id}-name`}
              value={name}
              disabled={disabled}
              maxLength={128}
              spellCheck={false}
              autoComplete="off"
              placeholder="review-pr"
              aria-invalid={problem?.field === "name" || undefined}
              onChange={(event) => {
                setName(event.target.value);

                if (problem?.field === "name") setProblem(undefined);
              }}
            />
            {problem?.field === "name" ? (
              <FieldError>{problem.message}</FieldError>
            ) : (
              <FieldDescription>Type /{trimmedName || "name"} to mention it.</FieldDescription>
            )}
          </Field>
        )}
        <Field data-invalid={problem?.field === "description" || undefined}>
          <FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
          <Input
            ref={descriptionInput}
            id={`${id}-description`}
            value={description}
            disabled={disabled}
            maxLength={skillDescriptionLimit}
            placeholder="Reviews a pull request for correctness and style"
            aria-invalid={problem?.field === "description" || undefined}
            onChange={(event) => {
              setDescription(event.target.value);

              if (problem?.field === "description") setProblem(undefined);
            }}
          />
          {problem?.field === "description" ? (
            <FieldError>{problem.message}</FieldError>
          ) : (
            <FieldDescription>Pi reads this to decide when the skill applies.</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-content`}>Instructions</FieldLabel>
          <Textarea
            id={`${id}-content`}
            value={content}
            disabled={disabled}
            maxLength={skillContentLimit}
            spellCheck={false}
            aria-busy={loading || undefined}
            placeholder={"# Review a pull request\n\n1. Read the diff…"}
            className="min-h-56"
            onChange={(event) => setContent(event.target.value)}
          />
          <FieldDescription>Markdown, written after the SKILL.md frontmatter.</FieldDescription>
        </Field>
      </FieldGroup>
      {problem?.field === "form" && <CommandError message={problem.message} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={disabled}>
          {(pending || loading) && <Spinner data-icon="inline-start" aria-hidden />}
          {skill ? "Save" : "Create skill"}
        </Button>
      </DialogFooter>
    </form>
  );
}
