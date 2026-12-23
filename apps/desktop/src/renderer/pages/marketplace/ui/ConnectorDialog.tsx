import { type McpExposure, type McpServer, mcpDescriptionLimit } from "@chef/domain";
import type { McpTransportInput } from "@chef/protocol";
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
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";

const exposures = [
  {
    value: "codemode",
    label: "Code mode",
    description:
      "Pi calls these tools from code-mode scripts. They aren't listed to the model, which keeps its context small.",
  },
  {
    value: "deferred",
    label: "Search",
    description: "The model finds these tools by searching for them, then can call them.",
  },
  {
    value: "direct",
    label: "Direct",
    description: "The model sees every tool from this server, like Pi's built-in tools.",
  },
  {
    value: "hidden",
    label: "Hidden",
    description: "Pi can't use any tool from this server.",
  },
] as const satisfies ReadonlyArray<{ value: McpExposure; label: string; description: string }>;

export type ConnectorDialogSession = {
  open: boolean;
  session: number;
  show(): void;
  onOpenChange(open: boolean): void;
};

export function useConnectorDialogSession(): ConnectorDialogSession {
  const [state, setState] = useState({ open: false, session: 0 });

  return {
    open: state.open,
    session: state.session,
    show: () => setState((current) => ({ open: true, session: current.session + 1 })),
    onOpenChange: (open) =>
      setState((current) => ({
        open,
        session: open && !current.open ? current.session + 1 : current.session,
      })),
  };
}

export function ConnectorDialog({
  dialog,
  server,
}: {
  dialog: ConnectorDialogSession;
  server?: McpServer;
}) {
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
        <ConnectorForm
          key={dialog.session}
          server={server}
          onDone={() => dialog.onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type Kind = "env" | "headers";

type Secret = { key: number; name: string; value: string; saved: string | null };

type Problem = { field: string; message: string };

const secretCopy = {
  env: {
    legend: "Environment variables",
    description: "Values stay on this computer and aren't shown again.",
    name: "Variable name",
    namePlaceholder: "API_KEY",
    add: "Add variable",
    unnamed: "Remove variable",
    missingName: "Enter a variable name.",
    invalidName: "Start with a letter or _, then use letters, numbers or _.",
  },
  headers: {
    legend: "Headers",
    description: "Sent with every request. Values stay on this computer and aren't shown again.",
    name: "Header name",
    namePlaceholder: "Authorization",
    add: "Add header",
    unnamed: "Remove header",
    missingName: "Enter a header name.",
    invalidName: "Use letters, numbers and - in header names.",
  },
} as const;

const namePattern = /^[A-Za-z0-9_-]+$/;
const variablePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const headerPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const urlPattern = /^https?:\/\/\S+$/;

function isBlank(row: Secret) {
  return row.saved === null && row.name.trim() === "" && row.value === "";
}

function keepsSaved(row: Secret) {
  return row.saved !== null && row.saved === row.name.trim() && row.value === "";
}

function secretInputs(rows: ReadonlyArray<Secret>) {
  return rows
    .filter((row) => !isBlank(row))
    .map((row) => ({ name: row.name.trim(), value: keepsSaved(row) ? null : row.value }));
}

function ConnectorForm({ server, onDone }: { server?: McpServer; onDone(): void }) {
  const id = useId();
  const nextKey = useRef(0);
  const saved = server?.transport;
  const savedRows = (names: ReadonlyArray<string>) =>
    names.map((name) => ({ key: nextKey.current++, name, value: "", saved: name }));

  const [name, setName] = useState(server?.name ?? "");
  const [description, setDescription] = useState(server?.description ?? "");
  const [transport, setTransport] = useState<"stdio" | "http">(saved?.type ?? "stdio");
  const [command, setCommand] = useState(saved?.type === "stdio" ? saved.command : "");
  const [args, setArgs] = useState(saved?.type === "stdio" ? saved.args.join("\n") : "");
  const [cwd, setCwd] = useState(saved?.type === "stdio" ? (saved.cwd ?? "") : "");
  const [env, setEnv] = useState<ReadonlyArray<Secret>>(() =>
    saved?.type === "stdio" ? savedRows(saved.env) : [],
  );

  const [url, setUrl] = useState(saved?.type === "http" ? saved.url : "");
  const [headers, setHeaders] = useState<ReadonlyArray<Secret>>(() =>
    saved?.type === "http" ? savedRows(saved.headers) : [],
  );

  const [exposure, setExposure] = useState<McpExposure>(server?.exposure ?? "codemode");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const trimmedName = name.trim();
  const exposureItems = exposures.map((item) => ({ value: item.value, label: item.label }));
  const chosenExposure = exposures.find((item) => item.value === exposure) ?? exposures[0];

  useEffect(() => {
    if (problem && problem.field !== "form")
      document.getElementById(`${id}-${problem.field}`)?.focus();
  }, [problem, id]);

  function clear(field: string) {
    if (problem?.field === field) setProblem(undefined);
  }

  function invalid(field: string) {
    return problem?.field === field || undefined;
  }

  function validateRows(kind: Kind, rows: ReadonlyArray<Secret>): Problem | undefined {
    const copy = secretCopy[kind];
    const pattern = kind === "env" ? variablePattern : headerPattern;
    const seen = new Set<string>();

    for (const row of rows) {
      if (isBlank(row)) continue;

      const rowName = row.name.trim();
      const identity = kind === "env" ? rowName : rowName.toLowerCase();
      const nameField = `${kind}-${row.key}-name`;

      if (rowName === "") return { field: nameField, message: copy.missingName };

      if (!pattern.test(rowName)) return { field: nameField, message: copy.invalidName };

      if (seen.has(identity)) return { field: nameField, message: "Use each name only once." };

      if (row.value === "" && !keepsSaved(row))
        return { field: `${kind}-${row.key}-value`, message: "Enter a value." };

      seen.add(identity);
    }

    return undefined;
  }

  function validate(): Problem | undefined {
    if (!server && trimmedName === "")
      return { field: "name", message: "Give the connector a name." };

    if (!server && !namePattern.test(trimmedName))
      return { field: "name", message: "Use only letters, numbers, - and _." };

    if (transport === "stdio") {
      if (command.trim() === "")
        return { field: "command", message: "Enter the command that starts the server." };

      return validateRows("env", env);
    }

    if (!urlPattern.test(url.trim()))
      return { field: "url", message: "Enter a URL that starts with https:// or http://." };

    return validateRows("headers", headers);
  }

  function transportInput(): McpTransportInput {
    if (transport === "http")
      return { type: "http", url: url.trim(), headers: secretInputs(headers) };

    return {
      type: "stdio",
      command: command.trim(),
      args: args
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== ""),
      cwd: cwd.trim() === "" ? null : cwd.trim(),
      env: secretInputs(env),
    };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending) return;
    const problemFound = validate();

    if (problemFound) {
      setProblem(problemFound);

      return;
    }

    setPending(true);
    setProblem(undefined);
    const fields = {
      description: description.trim(),
      transport: transportInput(),
      exposure,
    };

    const request = server
      ? desktop.mcpServer({ type: "update-mcp-server", name: server.name, ...fields })
      : desktop.mcpServer({
          type: "create-mcp-server",
          name: trimmedName,
          ...fields,
          enabled: true,
        });

    request.then(
      () => {
        onDone();
        toast.success(server ? `${server.name} saved` : `${trimmedName} added`);
      },
      (cause: unknown) => {
        setProblem({
          field: cause instanceof RequestError && cause.field === "name" ? "name" : "form",
          message: userMessage(cause),
        });

        setPending(false);
      },
    );
  }

  const rowsProps = { id, disabled: pending, problem, clear, invalid };

  return (
    <form
      className="grid gap-4"
      aria-label={server ? `Edit ${server.name}` : "Add connector"}
      noValidate
      onSubmit={submit}
    >
      <DialogHeader>
        <DialogTitle>{server ? `Edit ${server.name}` : "Add connector"}</DialogTitle>
        <DialogDescription>
          {server
            ? server.connector
              ? "Saved values stay hidden. Leave a value blank to keep it. Once you change a Marketplace connector, Chef no longer updates it."
              : "Saved values stay hidden. Leave a value blank to keep it."
            : "A connector is an MCP server. Pi can use its tools in every project, and tool calls go through your approval settings."}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={invalid("name")}>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            disabled={pending || server !== undefined}
            maxLength={64}
            spellCheck={false}
            autoComplete="off"
            placeholder="github"
            aria-invalid={invalid("name")}
            onChange={(event) => {
              setName(event.target.value);
              clear("name");
            }}
          />
          {problem?.field === "name" ? (
            <FieldError>{problem.message}</FieldError>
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
            maxLength={mcpDescriptionLimit}
            placeholder="Issues and pull requests on GitHub"
            onChange={(event) => setDescription(event.target.value)}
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
            onValueChange={(next) => {
              setTransport(next === "http" ? "http" : "stdio");
              setProblem(undefined);
            }}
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
        {transport === "stdio" ? (
          <>
            <Field data-invalid={invalid("command")}>
              <FieldLabel htmlFor={`${id}-command`}>Command</FieldLabel>
              <Input
                id={`${id}-command`}
                value={command}
                disabled={pending}
                spellCheck={false}
                autoComplete="off"
                placeholder="npx"
                aria-invalid={invalid("command")}
                onChange={(event) => {
                  setCommand(event.target.value);
                  clear("command");
                }}
              />
              {problem?.field === "command" ? (
                <FieldError>{problem.message}</FieldError>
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
                onChange={(event) => setArgs(event.target.value)}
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
                onChange={(event) => setCwd(event.target.value)}
              />
              <FieldDescription>Optional. The folder the command runs in.</FieldDescription>
            </Field>
            <SecretRows kind="env" rows={env} setRows={setEnv} nextKey={nextKey} {...rowsProps} />
          </>
        ) : (
          <>
            <Field data-invalid={invalid("url")}>
              <FieldLabel htmlFor={`${id}-url`}>URL</FieldLabel>
              <Input
                id={`${id}-url`}
                type="url"
                value={url}
                disabled={pending}
                spellCheck={false}
                autoComplete="off"
                placeholder="https://example.com/mcp"
                aria-invalid={invalid("url")}
                onChange={(event) => {
                  setUrl(event.target.value);
                  clear("url");
                }}
              />
              {problem?.field === "url" ? (
                <FieldError>{problem.message}</FieldError>
              ) : (
                <FieldDescription>
                  If the server uses OAuth, you can sign in after you add it.
                </FieldDescription>
              )}
            </Field>
            <SecretRows
              kind="headers"
              rows={headers}
              setRows={setHeaders}
              nextKey={nextKey}
              {...rowsProps}
            />
          </>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-exposure`}>Tool exposure</FieldLabel>
          <Select
            items={exposureItems}
            value={exposure}
            disabled={pending}
            onValueChange={(next) => {
              const item = exposures.find((option) => option.value === next);

              if (item) setExposure(item.value);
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
      {problem?.field === "form" && <CommandError message={problem.message} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {server ? "Save" : "Add connector"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function SecretRows({
  kind,
  rows,
  setRows,
  nextKey,
  id,
  disabled,
  problem,
  clear,
  invalid,
}: {
  kind: Kind;
  rows: ReadonlyArray<Secret>;
  setRows(update: (rows: ReadonlyArray<Secret>) => ReadonlyArray<Secret>): void;
  nextKey: { current: number };
  id: string;
  disabled: boolean;
  problem: Problem | undefined;
  clear(field: string): void;
  invalid(field: string): true | undefined;
}) {
  const copy = secretCopy[kind];
  const addButton = useRef<HTMLButtonElement>(null);
  const focusKey = useRef<number | null>(null);

  useEffect(() => {
    if (focusKey.current === null) return;

    document.getElementById(`${id}-${kind}-${focusKey.current}-name`)?.focus();
    focusKey.current = null;
  }, [rows, id, kind]);

  function change(key: number, patch: Partial<Pick<Secret, "name" | "value">>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function add() {
    const key = nextKey.current++;

    focusKey.current = key;
    setRows((current) => [...current, { key, name: "", value: "", saved: null }]);
  }

  function remove(key: number) {
    setRows((current) => current.filter((row) => row.key !== key));
    addButton.current?.focus();
  }

  return (
    <FieldSet>
      <FieldLegend variant="label">{copy.legend}</FieldLegend>
      <FieldDescription>{copy.description}</FieldDescription>
      {rows.map((row) => {
        const nameField = `${kind}-${row.key}-name`;
        const valueField = `${kind}-${row.key}-value`;
        const rowProblem =
          problem?.field === nameField || problem?.field === valueField ? problem : undefined;

        const rowName = row.name.trim();

        return (
          <Field key={row.key} data-invalid={rowProblem ? true : undefined}>
            <div className="flex items-center gap-2">
              <Input
                id={`${id}-${nameField}`}
                className="flex-1"
                value={row.name}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                placeholder={copy.namePlaceholder}
                aria-label={copy.name}
                aria-invalid={invalid(nameField)}
                onChange={(event) => {
                  change(row.key, { name: event.target.value });
                  clear(nameField);
                }}
              />
              <Input
                id={`${id}-${valueField}`}
                className="flex-1"
                type="password"
                value={row.value}
                disabled={disabled}
                autoComplete="off"
                placeholder={row.saved === rowName ? "Saved value is kept" : undefined}
                aria-label="Value"
                aria-invalid={invalid(valueField)}
                onChange={(event) => {
                  change(row.key, { value: event.target.value });
                  clear(valueField);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={rowName ? `Remove ${rowName}` : copy.unnamed}
                onClick={() => remove(row.key)}
              >
                <IconDelete aria-hidden="true" />
              </Button>
            </div>
            {rowProblem && <FieldError>{rowProblem.message}</FieldError>}
          </Field>
        );
      })}
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={add}
        >
          <IconAdd data-icon="inline-start" aria-hidden="true" />
          {copy.add}
        </Button>
      </div>
    </FieldSet>
  );
}
