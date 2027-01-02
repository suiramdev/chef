import type { McpExposure } from "@chef/domain";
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
  FieldLegend,
  FieldSet,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Textarea } from "@chef/ui/components/textarea";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import type { ReactNode, RefObject } from "react";

import { CommandError } from "../../../shared/ui/command-error";

const exposures = [
  {
    value: "codemode",
    label: "Code mode",
    description:
      "Agents call these tools from code-mode scripts. They aren't listed to the model, which keeps its context small.",
  },
  {
    value: "deferred",
    label: "Search",
    description: "The model finds these tools by searching for them, then can call them.",
  },
  {
    value: "direct",
    label: "Direct",
    description: "The model sees every tool from this server, like an agent's built-in tools.",
  },
  {
    value: "hidden",
    label: "Hidden",
    description: "Agents can't use any tool from this server.",
  },
] as const satisfies ReadonlyArray<{ value: McpExposure; label: string; description: string }>;

export type SecretKind = "env" | "headers";

const secretCopy = {
  env: {
    legend: "Environment variables",
    description: "Values stay on this computer and aren't shown again.",
    name: "Variable name",
    namePlaceholder: "API_KEY",
    add: "Add variable",
    unnamed: "Remove variable",
  },
  headers: {
    legend: "Headers",
    description: "Sent with every request. Values stay on this computer and aren't shown again.",
    name: "Header name",
    namePlaceholder: "Authorization",
    add: "Add header",
    unnamed: "Remove header",
  },
} as const;

export function ConnectorDialogView({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">{children}</DialogContent>
    </Dialog>
  );
}

export function ConnectorFormView({
  id,
  server,
  marketplace,
  name,
  nameProblem,
  onNameChange,
  description,
  descriptionLimit,
  onDescriptionChange,
  transport,
  onTransportChange,
  exposure,
  onExposureChange,
  pending,
  error,
  onCancel,
  onSubmit,
  children,
}: {
  id: string;
  server: string | undefined;
  marketplace: boolean;
  name: string;
  nameProblem: string | undefined;
  onNameChange(name: string): void;
  description: string;
  descriptionLimit: number;
  onDescriptionChange(description: string): void;
  transport: "stdio" | "http";
  onTransportChange(transport: "stdio" | "http"): void;
  exposure: McpExposure;
  onExposureChange(exposure: McpExposure): void;
  pending: boolean;
  error: string | undefined;
  onCancel(): void;
  onSubmit(): void;
  children: ReactNode;
}) {
  const exposureItems = exposures.map((item) => ({ value: item.value, label: item.label }));
  const chosenExposure = exposures.find((item) => item.value === exposure) ?? exposures[0];

  return (
    <form
      className="grid gap-4"
      aria-label={server ? `Edit ${server}` : "Add connector"}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{server ? `Edit ${server}` : "Add connector"}</DialogTitle>
        <DialogDescription>
          {server
            ? marketplace
              ? "Saved values stay hidden. Leave a value blank to keep it. Once you change a Marketplace connector, Chef no longer updates it."
              : "Saved values stay hidden. Leave a value blank to keep it."
            : "A connector is an MCP server. Your agents can use its tools in every project, and tool calls go through your approval settings."}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={nameProblem !== undefined || undefined}>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            disabled={pending || server !== undefined}
            maxLength={64}
            spellCheck={false}
            autoComplete="off"
            placeholder="github"
            aria-invalid={nameProblem !== undefined || undefined}
            onChange={(event) => onNameChange(event.target.value)}
          />
          {nameProblem !== undefined ? (
            <FieldError>{nameProblem}</FieldError>
          ) : (
            <FieldDescription>
              {server ? "The name can't be changed." : "Use letters, numbers, - and _."}
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
          <Input
            id={`${id}-description`}
            value={description}
            disabled={pending}
            maxLength={descriptionLimit}
            placeholder="Issues and pull requests on GitHub"
            onChange={(event) => onDescriptionChange(event.target.value)}
          />
          <FieldDescription>Optional.</FieldDescription>
        </Field>
        <FieldSet>
          <FieldLegend id={`${id}-transport`} variant="label">
            Transport
          </FieldLegend>
          <RadioGroup
            aria-labelledby={`${id}-transport`}
            value={transport}
            disabled={pending}
            onValueChange={(next) => onTransportChange(next === "http" ? "http" : "stdio")}
          >
            <Field orientation="horizontal">
              <RadioGroupItem
                id={`${id}-stdio`}
                value="stdio"
                aria-labelledby={`${id}-stdio-label`}
              />
              <FieldLabel id={`${id}-stdio-label`} htmlFor={`${id}-stdio`}>
                Local command (stdio)
              </FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <RadioGroupItem id={`${id}-http`} value="http" aria-labelledby={`${id}-http-label`} />
              <FieldLabel id={`${id}-http-label`} htmlFor={`${id}-http`}>
                Remote server (HTTP)
              </FieldLabel>
            </Field>
          </RadioGroup>
        </FieldSet>
        {children}
        <Field>
          <FieldLabel htmlFor={`${id}-exposure`}>Tool exposure</FieldLabel>
          <Select
            items={exposureItems}
            value={exposure}
            disabled={pending}
            onValueChange={(next) => {
              const item = exposures.find((option) => option.value === next);

              if (item) onExposureChange(item.value);
            }}
          >
            <SelectTrigger
              id={`${id}-exposure`}
              className="w-full"
              aria-describedby={`${id}-exposure-description`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {exposureItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription id={`${id}-exposure-description`}>
            {chosenExposure.description}
          </FieldDescription>
        </Field>
      </FieldGroup>
      {error !== undefined && <CommandError message={error} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          {server ? "Save" : "Add connector"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CommandFields({
  id,
  command,
  commandProblem,
  onCommandChange,
  args,
  onArgsChange,
  cwd,
  onCwdChange,
  pending,
}: {
  id: string;
  command: string;
  commandProblem: string | undefined;
  onCommandChange(command: string): void;
  args: string;
  onArgsChange(args: string): void;
  cwd: string;
  onCwdChange(cwd: string): void;
  pending: boolean;
}) {
  return (
    <>
      <Field data-invalid={commandProblem !== undefined || undefined}>
        <FieldLabel htmlFor={`${id}-command`}>Command</FieldLabel>
        <Input
          id={`${id}-command`}
          value={command}
          disabled={pending}
          spellCheck={false}
          autoComplete="off"
          placeholder="npx"
          aria-invalid={commandProblem !== undefined || undefined}
          onChange={(event) => onCommandChange(event.target.value)}
        />
        {commandProblem !== undefined ? (
          <FieldError>{commandProblem}</FieldError>
        ) : (
          <FieldDescription>The program that starts the server.</FieldDescription>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-args`}>Arguments</FieldLabel>
        <Textarea
          id={`${id}-args`}
          value={args}
          disabled={pending}
          spellCheck={false}
          placeholder={"-y\n@modelcontextprotocol/server-github"}
          onChange={(event) => onArgsChange(event.target.value)}
        />
        <FieldDescription>One argument per line.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-cwd`}>Working directory</FieldLabel>
        <Input
          id={`${id}-cwd`}
          value={cwd}
          disabled={pending}
          spellCheck={false}
          autoComplete="off"
          placeholder="/Users/you/tools"
          onChange={(event) => onCwdChange(event.target.value)}
        />
        <FieldDescription>Optional. The folder the command runs in.</FieldDescription>
      </Field>
    </>
  );
}

export function UrlField({
  id,
  url,
  problem,
  onUrlChange,
  pending,
}: {
  id: string;
  url: string;
  problem: string | undefined;
  onUrlChange(url: string): void;
  pending: boolean;
}) {
  return (
    <Field data-invalid={problem !== undefined || undefined}>
      <FieldLabel htmlFor={`${id}-url`}>URL</FieldLabel>
      <Input
        id={`${id}-url`}
        type="url"
        value={url}
        disabled={pending}
        spellCheck={false}
        autoComplete="off"
        placeholder="https://example.com/mcp"
        aria-invalid={problem !== undefined || undefined}
        onChange={(event) => onUrlChange(event.target.value)}
      />
      {problem !== undefined ? (
        <FieldError>{problem}</FieldError>
      ) : (
        <FieldDescription>
          If the server uses OAuth, you can sign in after you add it.
        </FieldDescription>
      )}
    </Field>
  );
}

export function SecretRowsView({
  kind,
  addButton,
  disabled,
  onAdd,
  children,
}: {
  kind: SecretKind;
  addButton?: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  onAdd(): void;
  children?: ReactNode;
}) {
  const copy = secretCopy[kind];

  return (
    <FieldSet>
      <FieldLegend variant="label">{copy.legend}</FieldLegend>
      <FieldDescription>{copy.description}</FieldDescription>
      {children}
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={onAdd}
        >
          <IconAdd data-icon="inline-start" aria-hidden="true" />
          {copy.add}
        </Button>
      </div>
    </FieldSet>
  );
}

export function SecretRowView({
  kind,
  nameId,
  name,
  nameProblem,
  onNameChange,
  valueId,
  value,
  valueProblem,
  onValueChange,
  saved,
  disabled,
  onRemove,
}: {
  kind: SecretKind;
  nameId: string;
  name: string;
  nameProblem: string | undefined;
  onNameChange(name: string): void;
  valueId: string;
  value: string;
  valueProblem: string | undefined;
  onValueChange(value: string): void;
  saved: boolean;
  disabled: boolean;
  onRemove(): void;
}) {
  const copy = secretCopy[kind];
  const rowName = name.trim();
  const problem = nameProblem ?? valueProblem;
  const removeLabel = rowName ? `Remove ${rowName}` : copy.unnamed;

  return (
    <Field data-invalid={problem !== undefined || undefined}>
      <div className="flex items-center gap-2">
        <Input
          id={nameId}
          className="flex-1"
          value={name}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={copy.namePlaceholder}
          aria-label={copy.name}
          aria-invalid={nameProblem !== undefined || undefined}
          onChange={(event) => onNameChange(event.target.value)}
        />
        <Input
          id={valueId}
          className="flex-1"
          type="password"
          value={value}
          disabled={disabled}
          autoComplete="off"
          placeholder={saved ? "Saved value is kept" : undefined}
          aria-label="Value"
          aria-invalid={valueProblem !== undefined || undefined}
          onChange={(event) => onValueChange(event.target.value)}
        />
        <WithTooltip label={removeLabel}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={removeLabel}
            onClick={onRemove}
          >
            <IconDelete aria-hidden="true" />
          </Button>
        </WithTooltip>
      </div>
      {problem !== undefined && <FieldError>{problem}</FieldError>}
    </Field>
  );
}
