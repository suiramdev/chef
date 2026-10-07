import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Kbd } from "@chef/ui/components/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import {
  ConversationPrompt,
  containsRepositoryMention,
  mentionedRepositoryIds,
  repositoryMention,
} from "../../../shared/ui/conversation-prompt";

export function NewThreadComposer({
  initialProjectId,
  initialAgentAccountId,
}: {
  initialProjectId?: string;
  initialAgentAccountId?: string;
}) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const id = useId();
  const projects = view.status === "ready" ? view.snapshot.projects : [];
  const agentAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const initialProject =
    projects.find((item) => item.id === initialProjectId) ??
    (initialProjectId === undefined && projects.length === 1 ? projects[0] : undefined);

  const [projectId, setProjectId] = useState<string | null>(initialProject?.id ?? null);
  const [agentAccountId, setAgentAccountId] = useState<string | null>(
    initialAgentAccountId ?? null,
  );
  const [prompt, setPrompt] = useState("");
  const [staleMentions, setStaleMentions] = useState<string[]>([]);
  const [mode, setMode] = useState<"worktree" | "checkout">("worktree");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: string }>();
  const project = projects.find((item) => item.id === projectId);
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const accountsLoading = agentAccounts.some(
    (account) => !accountStatuses[account.id] || accountStatuses[account.id]?.loading,
  );

  const available = agentAccounts.filter((account) => {
    const load = accountStatuses[account.id];

    return !load?.loading && !load?.error && load?.status?.available;
  });

  const selectedAccount = agentAccounts.find((account) => account.id === agentAccountId);
  const selectedLoad = agentAccountId ? accountStatuses[agentAccountId] : undefined;
  const selectedStatus = selectedLoad?.status;
  const selectedLoading =
    agentAccountId === null ? accountsLoading : (selectedLoad?.loading ?? false);

  const subscriptionRequirement =
    selectedAccount &&
    selectedAccount.configDirectory !== null &&
    selectedStatus?.available &&
    (selectedStatus.authentication !== "ready" || selectedStatus.authKind !== "subscription")
      ? "Additional agent accounts require a confirmed subscription. Use the native login command in Agent accounts settings, then refresh accounts."
      : undefined;

  const prerequisite =
    error?.field === "account"
      ? error.message
      : (selectedLoad?.error ??
        (selectedStatus && !selectedStatus.available
          ? (selectedStatus.message ??
            "This account is unavailable. Install its native CLI, then refresh accounts.")
          : (subscriptionRequirement ??
            (selectedStatus?.authentication === "required"
              ? (selectedStatus.message ??
                "Use this account's native login command, then refresh accounts.")
              : selectedStatus?.authentication === "unknown"
                ? (selectedStatus.message ??
                  "Native authentication is unverified. Check this account's connection before starting.")
                : !selectedAccount && !accountsLoading
                  ? "Choose an available agent account. Install or connect its native CLI, then refresh accounts."
                  : undefined))));

  const accountItems = agentAccounts.map((account) => ({
    value: account.id,
    label: `${account.name} · ${account.harnessId === "claude" ? "Claude Code" : "Codex"}`,
  }));

  if (agentAccountId && !selectedAccount)
    accountItems.push({ value: agentAccountId, label: "Account unavailable" });

  const mentionWarning =
    "Repository mentions came from another Project. Remove them and reselect the repositories before starting.";

  const current = useRef(true);
  const submitting = useRef(false);
  const fields = useRef<Record<string, HTMLElement | null>>({});
  const restoreField = useRef<string | undefined>(undefined);

  useEffect(() => {
    current.current = true;

    return () => {
      current.current = false;
    };
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [agentAccounts, loadAccounts]);

  useEffect(() => {
    if (agentAccountId !== null) return;
    const initial =
      available.find(
        (account) =>
          accountStatuses[account.id]?.status?.authentication === "ready" &&
          (account.configDirectory === null ||
            accountStatuses[account.id]?.status?.authKind === "subscription"),
      ) ??
      (accountsLoading ? undefined : available.find((account) => account.configDirectory === null));

    if (initial) setAgentAccountId(initial.id);
  }, [agentAccountId, accountsLoading, available, accountStatuses]);

  useEffect(() => {
    if (!busy && restoreField.current) {
      focusField(restoreField.current);
      restoreField.current = undefined;
    }
  }, [busy, error]);

  function changeProject(value: string | null) {
    if (value === projectId) return;
    const repositories = project?.repositories ?? [];
    const mentions = repositories
      .filter((repository) =>
        containsRepositoryMention(prompt, repositoryMention(repository, repositories)),
      )
      .map((repository) => repositoryMention(repository, repositories));

    setStaleMentions((current) => [...new Set([...current, ...mentions])]);
    setProjectId(value);
    setError(undefined);
  }

  function changePrompt(value: string) {
    setPrompt(value);
    setError((current) => (current?.field === "prompt" ? undefined : current));
    setStaleMentions((current) =>
      current.filter((mention) => containsRepositoryMention(value, mention)),
    );
  }

  function focusField(field: string) {
    const target = fields.current[field];
    target?.focus();

    if (!target || document.activeElement !== target) fields.current.prompt?.focus();
  }

  function fail(message: string, field = "prompt") {
    const input = field === "project" || field === "account" ? field : "prompt";
    setError({ message, field: input });

    if (submitting.current) restoreField.current = input;
    else focusField(input);
  }

  async function submit() {
    if (submitting.current) return;
    if (!project) return fail("Choose a Project before starting a conversation.", "project");
    if (staleMentions.length > 0) return fail(mentionWarning);
    if (!selectedAccount || !selectedStatus?.available || selectedLoad?.error || selectedLoading)
      return fail(
        selectedLoad?.error ??
          selectedStatus?.message ??
          "Choose an available agent account. Refresh accounts or open Agent accounts settings.",
        "account",
      );

    if (subscriptionRequirement) return fail(subscriptionRequirement, "account");

    if (selectedStatus.authentication === "required")
      return fail(
        selectedStatus.message ?? "Use this account's native login command, then refresh accounts.",
        "account",
      );

    if (!prompt.trim()) return fail("Describe what you would like the agent to work on.");
    if (prompt.length > 16384) return fail("Shorten your prompt to 16,384 characters or fewer.");
    submitting.current = true;
    setBusy(true);
    setError(undefined);

    try {
      const response = await desktop.startConversation({
        type: "start-conversation",
        projectId: project.id,
        agentAccountId: selectedAccount.id,
        mode,
        prompt,
        repositoryIds: mentionedRepositoryIds(prompt, project.repositories),
      });

      if (current.current)
        await navigate({ to: "/threads/$threadId", params: { threadId: response.threadId } });
    } catch (failure) {
      if (current.current)
        fail(userMessage(failure), failure instanceof RequestError ? failure.field : undefined);
    } finally {
      submitting.current = false;

      if (current.current) setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="m-auto w-full max-w-3xl px-6 py-12">
      <h1 id={`${id}-title`} className="sr-only">
        New thread
      </h1>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label htmlFor={`${id}-project`}>Project</label>
        <Select
          items={projects.map((item) => ({ value: item.id, label: item.name }))}
          value={projectId}
          disabled={busy || projects.length === 0}
          onValueChange={changeProject}
        >
          <SelectTrigger
            id={`${id}-project`}
            className="max-w-full"
            ref={(element) => {
              fields.current.project = element;
            }}
            aria-invalid={error?.field === "project"}
            aria-describedby={error?.field === "project" ? `${id}-error` : undefined}
          >
            <SelectValue placeholder="Choose a Project" />
          </SelectTrigger>
          <SelectContent>
            {projects.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {projects.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <h2>Create a Project to start</h2>
            </EmptyTitle>
            <EmptyDescription>
              Projects group your work. Repositories are optional.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link to="/settings/projects" />}>Manage Projects</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <h2 className="mb-2 text-base font-medium">Prompt</h2>
          <ConversationPrompt
            value={prompt}
            onValueChange={changePrompt}
            repositories={project?.repositories ?? []}
            onSubmit={() => void submit()}
            busy={busy || selectedLoading}
            disabled={busy || view.status !== "ready"}
            submitDisabled={subscriptionRequirement !== undefined}
            label="Prompt"
            submitLabel="Start conversation"
            submitProgress={busy ? "Starting conversation…" : undefined}
            error={
              staleMentions.length > 0
                ? mentionWarning
                : error?.field === "prompt"
                  ? error.message
                  : undefined
            }
            autoFocus
            inputRef={(element) => {
              fields.current.prompt = element;
            }}
          >
            <label htmlFor={`${id}-mode`}>Workspace</label>
            <Select
              items={[
                { value: "worktree", label: "New worktree" },
                { value: "checkout", label: "Existing checkout" },
              ]}
              value={mode}
              disabled={busy}
              onValueChange={(value) => {
                if (value === "worktree" || value === "checkout") setMode(value);
              }}
            >
              <SelectTrigger id={`${id}-mode`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="worktree">New worktree</SelectItem>
                <SelectItem value="checkout">Existing checkout</SelectItem>
              </SelectContent>
            </Select>
            <label htmlFor={`${id}-account`}>Agent account</label>
            <Select
              items={accountItems}
              value={agentAccountId}
              disabled={busy || available.length === 0}
              onValueChange={(value) => {
                const selected = available.find((account) => account.id === value);

                if (selected) setAgentAccountId(selected.id);
                setError(undefined);
              }}
            >
              <SelectTrigger
                id={`${id}-account`}
                ref={(element) => {
                  fields.current.account = element;
                }}
                aria-invalid={error?.field === "account"}
                aria-describedby={prerequisite ? `${id}-account-error` : undefined}
              >
                <SelectValue
                  placeholder={accountsLoading ? "Checking accounts…" : "No available account"}
                />
              </SelectTrigger>
              <SelectContent>
                {accountItems.map((item) => {
                  const load = accountStatuses[item.value];
                  const status = load?.status;

                  return (
                    <SelectItem
                      key={item.value}
                      value={item.value}
                      disabled={load?.loading || Boolean(load?.error) || !status?.available}
                    >
                      {item.label}
                      {load?.loading
                        ? " · Checking"
                        : load?.error
                          ? " · Status unavailable"
                          : !status?.available
                            ? " · Unavailable"
                            : status.authentication === "required"
                              ? " · Sign-in required"
                              : status.authKind === "api-key"
                                ? " · API billing"
                                : status.authKind === "subscription"
                                  ? ""
                                  : " · Billing unverified"}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </ConversationPrompt>
        </>
      )}
      {error?.field === "project" && (
        <Alert id={`${id}-error`} variant="destructive">
          <AlertTitle>Choose a Project</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      {projects.length > 0 && (
        <div className="mt-3 space-y-3">
          {project && (
            <p className="text-sm text-muted-foreground">
              {mode === "checkout"
                ? "Existing checkouts are edited directly, including uncommitted files."
                : "The agent chooses repositories and creates separate worktrees."}
            </p>
          )}
          {project?.repositories.length === 0 && (
            <p className="text-sm text-muted-foreground">
              This Project has no repositories. Start without repository context.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            <Kbd>@</Kbd> Add repository context near the Prompt. Enter to send; Shift+Enter for a
            new line.
          </p>
          {prerequisite && (
            <Alert id={`${id}-account-error`}>
              <AlertTitle>Agent account needs attention</AlertTitle>
              <AlertDescription>
                <p>{prerequisite}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || selectedLoading}
                    onClick={() => {
                      setError((current) => (current?.field === "account" ? undefined : current));
                      refreshAccounts();
                    }}
                  >
                    Refresh accounts
                  </Button>
                  <Button variant="outline" size="sm" render={<Link to="/settings/accounts" />}>
                    Open Agent accounts settings
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          {selectedStatus?.authKind === "api-key" && (
            <p className="text-sm text-muted-foreground">API billing applies to this account.</p>
          )}
          {selectedStatus?.authKind === "unknown" && (
            <p className="text-sm text-muted-foreground">Billing is unverified for this account.</p>
          )}
          <details>
            <summary className="cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-ring">
              Account availability
            </summary>
            <div className="mt-2 space-y-3">
              <ul className="space-y-1 text-sm text-muted-foreground">
                {agentAccounts.map((account) => (
                  <li key={account.id}>
                    {account.name}:{" "}
                    {accountStatuses[account.id]?.error ??
                      accountStatuses[account.id]?.status?.message ??
                      (accountStatuses[account.id]?.loading
                        ? "Checking…"
                        : accountStatuses[account.id]?.status?.available
                          ? "Available."
                          : "Unavailable.")}
                  </li>
                ))}
              </ul>
              {!prerequisite && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || selectedLoading}
                    onClick={() => refreshAccounts()}
                  >
                    Refresh accounts
                  </Button>
                  <Button variant="outline" size="sm" render={<Link to="/settings/accounts" />}>
                    Open Agent accounts settings
                  </Button>
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
