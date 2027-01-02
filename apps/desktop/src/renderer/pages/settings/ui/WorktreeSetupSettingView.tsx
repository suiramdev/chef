import { Button } from "@chef/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, useState } from "react";

import { SettingsCard } from "./SettingsLayout";

const listed = (text: string) => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  ),
];

export function WorktreeSetupSettingView({
  repositoryName,
  files,
  command,
  saving,
  error,
  onSave,
}: {
  repositoryName: string;
  files: string;
  command: string;
  saving: boolean;
  error: string | undefined;
  onSave(next: { files: ReadonlyArray<string>; command: string }): void;
}) {
  const id = useId();
  const [draftFiles, setDraftFiles] = useState(files);
  const [draftCommand, setDraftCommand] = useState(command);
  const next = { files: listed(draftFiles), command: draftCommand.trim() };
  const changed = next.files.join("\n") !== files || next.command !== command;

  return (
    <SettingsCard>
      <form
        aria-label={`New worktrees of ${repositoryName}`}
        className="flex flex-col gap-4 p-4"
        onSubmit={(event) => {
          event.preventDefault();

          if (changed && !saving) onSave(next);
        }}
      >
        <h3 className="text-body weight-semibold break-words">{repositoryName}</h3>
        <Field>
          <FieldLabel htmlFor={`${id}-files`}>Files to copy</FieldLabel>
          <Textarea
            id={`${id}-files`}
            aria-describedby={`${id}-files-hint`}
            value={draftFiles}
            readOnly={saving}
            spellCheck={false}
            placeholder={".env\napps/api/.env.local"}
            onChange={(event) => setDraftFiles(event.target.value)}
          />
          <FieldDescription id={`${id}-files-hint`}>
            Files or folders Git ignores, one path per line, relative to the repository. A file
            already in the worktree is never replaced.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-command`}>Setup command</FieldLabel>
          <Input
            id={`${id}-command`}
            aria-describedby={`${id}-command-hint`}
            value={draftCommand}
            maxLength={1024}
            readOnly={saving}
            spellCheck={false}
            placeholder="bun install"
            onChange={(event) => setDraftCommand(event.target.value)}
          />
          <FieldDescription id={`${id}-command-hint`}>
            Runs at the root of the worktree, without asking for approval, for up to 10 minutes.
          </FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" size="sm" className="self-end" disabled={!changed || saving}>
          Save
        </Button>
      </form>
    </SettingsCard>
  );
}
