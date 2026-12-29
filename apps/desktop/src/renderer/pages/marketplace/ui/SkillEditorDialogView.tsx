import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useId, type ReactNode, type RefObject } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function SkillEditorDialogView({
  onClose,
  children,
}: {
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">{children}</DialogContent>
    </Dialog>
  );
}

export function SkillFormView({
  skill,
  directory,
  nameInput,
  name,
  nameLimit,
  nameProblem,
  onNameChange,
  descriptionInput,
  description,
  descriptionLimit,
  descriptionProblem,
  onDescriptionChange,
  content,
  contentLimit,
  onContentChange,
  loading,
  pending,
  error,
  onCancel,
  onSubmit,
}: {
  skill?: string;
  directory?: string;
  nameInput: RefObject<HTMLInputElement | null>;
  name: string;
  nameLimit: number;
  nameProblem: string | undefined;
  onNameChange(name: string): void;
  descriptionInput: RefObject<HTMLInputElement | null>;
  description: string;
  descriptionLimit: number;
  descriptionProblem: string | undefined;
  onDescriptionChange(description: string): void;
  content: string;
  contentLimit: number;
  onContentChange(content: string): void;
  loading: boolean;
  pending: boolean;
  error: string | undefined;
  onCancel(): void;
  onSubmit(): void;
}) {
  const id = useId();
  const disabled = pending || loading;

  return (
    <form
      className="grid gap-4"
      aria-label={skill ? `Edit ${skill}` : "New skill"}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{skill ? `Edit ${skill}` : "New skill"}</DialogTitle>
        <DialogDescription>
          {skill
            ? `Saved to ${directory}/SKILL.md.`
            : "Chef writes a SKILL.md that Pi can use in every project."}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {!skill && (
          <Field data-invalid={nameProblem !== undefined || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              ref={nameInput}
              id={`${id}-name`}
              value={name}
              disabled={disabled}
              maxLength={nameLimit}
              spellCheck={false}
              autoComplete="off"
              placeholder="review-pr"
              aria-invalid={nameProblem !== undefined || undefined}
              onChange={(event) => onNameChange(event.target.value)}
            />
            {nameProblem !== undefined ? (
              <FieldError>{nameProblem}</FieldError>
            ) : (
              <FieldDescription>Type /{name.trim() || "name"} to mention it.</FieldDescription>
            )}
          </Field>
        )}
        <Field data-invalid={descriptionProblem !== undefined || undefined}>
          <FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
          <Input
            ref={descriptionInput}
            id={`${id}-description`}
            value={description}
            disabled={disabled}
            maxLength={descriptionLimit}
            placeholder="Reviews a pull request for correctness and style"
            aria-invalid={descriptionProblem !== undefined || undefined}
            onChange={(event) => onDescriptionChange(event.target.value)}
          />
          {descriptionProblem !== undefined ? (
            <FieldError>{descriptionProblem}</FieldError>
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
            maxLength={contentLimit}
            spellCheck={false}
            aria-busy={loading || undefined}
            placeholder={"# Review a pull request\n\n1. Read the diff…"}
            className="min-h-56"
            onChange={(event) => onContentChange(event.target.value)}
          />
          <FieldDescription>Markdown, written after the SKILL.md frontmatter.</FieldDescription>
        </Field>
      </FieldGroup>
      {error !== undefined && <CommandError message={error} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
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
