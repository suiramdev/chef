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
import { useEffect, useId, useRef } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export type SkillOrigin = "source" | "folder";

const copy = {
  source: {
    title: "Add from skills.sh or Git",
    label: "Source",
    placeholder: "vercel-labs/agent-skills",
    help: "owner/repo adds every skill in it; owner/repo@skill adds one.",
  },
  folder: {
    title: "Add from a folder",
    label: "Folder",
    placeholder: "~/skills/release-checklist",
    help: "The full path to a folder with a SKILL.md in it.",
  },
} as const;

export function AddSkillDialogView({
  origin,
  source,
  invalid,
  error,
  pending,
  onSourceChange,
  onChoose,
  onSubmit,
  onClose,
}: {
  origin: SkillOrigin;
  source: string;
  invalid: string | undefined;
  error: string | undefined;
  pending: boolean;
  onSourceChange(source: string): void;
  onChoose(): void;
  onSubmit(): void;
  onClose(): void;
}) {
  const id = useId();
  const text = copy[origin];
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid]);

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <form
          className="grid gap-4"
          aria-label={text.title}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{text.title}</DialogTitle>
            <DialogDescription>
              {origin === "source" ? (
                <>
                  Installs with the skills CLI, for every project. Find sources on{" "}
                  <a
                    href="https://skills.sh"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    skills.sh
                  </a>
                  .
                </>
              ) : (
                "Copies the folder into Chef’s skills, for every project."
              )}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={invalid !== undefined || undefined}>
              <FieldLabel htmlFor={`${id}-source`}>{text.label}</FieldLabel>
              <div className="flex gap-2">
                <Input
                  ref={input}
                  id={`${id}-source`}
                  value={source}
                  disabled={pending}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={text.placeholder}
                  aria-invalid={invalid !== undefined || undefined}
                  onChange={(event) => onSourceChange(event.target.value)}
                />
                {origin === "folder" && (
                  <Button type="button" variant="outline" disabled={pending} onClick={onChoose}>
                    Choose…
                  </Button>
                )}
              </div>
              {invalid ? (
                <FieldError>{invalid}</FieldError>
              ) : (
                <FieldDescription>{text.help}</FieldDescription>
              )}
            </Field>
          </FieldGroup>
          {error && <CommandError message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              {pending ? "Installing…" : "Install"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
