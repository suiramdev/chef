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
import { Textarea } from "@chef/ui/components/textarea";
import { type FormEvent, useId, useRef, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";

const commandProblemOf = (command: string) => {
  if (command === "") return "Enter the command that starts the agent.";

  return /\s/.test(command) && !/[\\/]/.test(command)
    ? "Enter only the program here, and its arguments below."
    : null;
};

export function CustomAgentDialogView({
  editing,
  initialName,
  initialCommand,
  initialArgs,
  pending,
  problem,
  onSave,
  onClose,
}: {
  editing: boolean;
  initialName: string;
  initialCommand: string;
  initialArgs: string;
  pending: boolean;
  problem: string | null;
  onSave(agent: { name: string; command: string; args: ReadonlyArray<string> }): void;
  onClose(): void;
}) {
  const id = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const commandInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialName);
  const [command, setCommand] = useState(initialCommand);
  const [args, setArgs] = useState(initialArgs);
  const [checked, setChecked] = useState(false);
  const nameProblem = checked && name.trim() === "" ? "Enter a name." : null;
  const commandProblem = checked ? commandProblemOf(command.trim()) : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);

    if (name.trim() === "") return nameInput.current?.focus();

    if (commandProblemOf(command.trim())) return commandInput.current?.focus();

    onSave({
      name: name.trim(),
      command: command.trim(),
      args: args
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto" initialFocus={nameInput}>
        <form className="grid gap-4" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit custom agent" : "Add a custom agent"}</DialogTitle>
            <DialogDescription>
              Chef runs this command on the computer it works on and talks to it through ACP. Only
              add an agent you trust.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={nameProblem !== null || undefined}>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                ref={nameInput}
                id={`${id}-name`}
                value={name}
                maxLength={64}
                disabled={pending}
                autoComplete="off"
                aria-invalid={nameProblem !== null || undefined}
                aria-describedby={nameProblem ? `${id}-name-problem` : undefined}
                onChange={(event) => setName(event.target.value)}
              />
              {nameProblem && <FieldError id={`${id}-name-problem`}>{nameProblem}</FieldError>}
            </Field>
            <Field data-invalid={commandProblem !== null || undefined}>
              <FieldLabel htmlFor={`${id}-command`}>Command</FieldLabel>
              <Input
                ref={commandInput}
                id={`${id}-command`}
                value={command}
                maxLength={4096}
                disabled={pending}
                spellCheck={false}
                autoComplete="off"
                placeholder="my-agent"
                aria-invalid={commandProblem !== null || undefined}
                aria-describedby={`${id}-command-help`}
                onChange={(event) => setCommand(event.target.value)}
              />
              {commandProblem ? (
                <FieldError id={`${id}-command-help`}>{commandProblem}</FieldError>
              ) : (
                <FieldDescription id={`${id}-command-help`}>
                  A program on your PATH, or its full path.
                </FieldDescription>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-args`}>Arguments</FieldLabel>
              <Textarea
                id={`${id}-args`}
                value={args}
                disabled={pending}
                spellCheck={false}
                placeholder="acp"
                aria-describedby={`${id}-args-help`}
                onChange={(event) => setArgs(event.target.value)}
              />
              <FieldDescription id={`${id}-args-help`}>
                Optional, one per line. Many agents need one to turn on ACP.
              </FieldDescription>
            </Field>
          </FieldGroup>
          {problem && <CommandError message={problem} />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {editing ? "Save" : "Add agent"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
