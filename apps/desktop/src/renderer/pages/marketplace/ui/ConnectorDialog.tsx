import { type McpExposure, type McpServer, mcpDescriptionLimit } from "@chef/domain";
import type { McpTransportInput } from "@chef/protocol";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import {
  CommandFields,
  ConnectorDialogView,
  ConnectorFormView,
  SecretRowsView,
  SecretRowView,
  type SecretKind,
  UrlField,
} from "./ConnectorDialogView";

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
    <ConnectorDialogView open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <ConnectorForm
        key={dialog.session}
        server={server}
        onDone={() => dialog.onOpenChange(false)}
      />
    </ConnectorDialogView>
  );
}

type Secret = { key: number; name: string; value: string; saved: string | null };

type Problem = { field: string; message: string };

const nameErrors = {
  env: {
    missing: "Enter a variable name.",
    invalid: "Start with a letter or _, then use letters, numbers or _.",
  },
  headers: {
    missing: "Enter a header name.",
    invalid: "Use letters, numbers and - in header names.",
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

  useEffect(() => {
    if (problem && problem.field !== "form")
      document.getElementById(`${id}-${problem.field}`)?.focus();
  }, [problem, id]);

  function clear(field: string) {
    if (problem?.field === field) setProblem(undefined);
  }

  function validateRows(kind: SecretKind, rows: ReadonlyArray<Secret>): Problem | undefined {
    const errors = nameErrors[kind];
    const pattern = kind === "env" ? variablePattern : headerPattern;
    const seen = new Set<string>();

    for (const row of rows) {
      if (isBlank(row)) continue;

      const rowName = row.name.trim();
      const identity = kind === "env" ? rowName : rowName.toLowerCase();
      const nameField = `${kind}-${row.key}-name`;

      if (rowName === "") return { field: nameField, message: errors.missing };

      if (!pattern.test(rowName)) return { field: nameField, message: errors.invalid };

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

  function submit() {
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

  const rowsProps = { id, disabled: pending, problem, clear };

  const problemOf = (field: string) => (problem?.field === field ? problem.message : undefined);

  return (
    <ConnectorFormView
      id={id}
      server={server?.name}
      marketplace={Boolean(server?.connector)}
      name={name}
      nameProblem={problemOf("name")}
      onNameChange={(next) => {
        setName(next);
        clear("name");
      }}
      description={description}
      descriptionLimit={mcpDescriptionLimit}
      onDescriptionChange={setDescription}
      transport={transport}
      onTransportChange={(next) => {
        setTransport(next);
        setProblem(undefined);
      }}
      exposure={exposure}
      onExposureChange={setExposure}
      pending={pending}
      error={problemOf("form")}
      onCancel={onDone}
      onSubmit={submit}
    >
      {transport === "stdio" ? (
        <>
          <CommandFields
            id={id}
            command={command}
            commandProblem={problemOf("command")}
            onCommandChange={(next) => {
              setCommand(next);
              clear("command");
            }}
            args={args}
            onArgsChange={setArgs}
            cwd={cwd}
            onCwdChange={setCwd}
            pending={pending}
          />
          <SecretRows
            key="env"
            kind="env"
            rows={env}
            setRows={setEnv}
            nextKey={nextKey}
            {...rowsProps}
          />
        </>
      ) : (
        <>
          <UrlField
            id={id}
            url={url}
            problem={problemOf("url")}
            onUrlChange={(next) => {
              setUrl(next);
              clear("url");
            }}
            pending={pending}
          />
          <SecretRows
            key="headers"
            kind="headers"
            rows={headers}
            setRows={setHeaders}
            nextKey={nextKey}
            {...rowsProps}
          />
        </>
      )}
    </ConnectorFormView>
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
}: {
  kind: SecretKind;
  rows: ReadonlyArray<Secret>;
  setRows(update: (rows: ReadonlyArray<Secret>) => ReadonlyArray<Secret>): void;
  nextKey: { current: number };
  id: string;
  disabled: boolean;
  problem: Problem | undefined;
  clear(field: string): void;
}) {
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
    <SecretRowsView kind={kind} addButton={addButton} disabled={disabled} onAdd={add}>
      {rows.map((row) => {
        const nameField = `${kind}-${row.key}-name`;
        const valueField = `${kind}-${row.key}-value`;

        return (
          <SecretRowView
            key={row.key}
            kind={kind}
            nameId={`${id}-${nameField}`}
            name={row.name}
            nameProblem={problem?.field === nameField ? problem.message : undefined}
            onNameChange={(name) => {
              change(row.key, { name });
              clear(nameField);
            }}
            valueId={`${id}-${valueField}`}
            value={row.value}
            valueProblem={problem?.field === valueField ? problem.message : undefined}
            onValueChange={(value) => {
              change(row.key, { value });
              clear(valueField);
            }}
            saved={row.saved === row.name.trim()}
            disabled={disabled}
            onRemove={() => remove(row.key)}
          />
        );
      })}
    </SecretRowsView>
  );
}
