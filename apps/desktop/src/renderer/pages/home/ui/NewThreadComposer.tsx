import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ComposerControl, ComposerControlSeparator } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";

import {
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
  type ModelTraits,
} from "../../../features/select-model";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import {
  PromptComposer,
  PromptSubmit,
  containsRepositoryMention,
  mentionedRepositoryIds,
  repositoryMention,
} from "../../../shared/ui/prompt-composer";

const workspaceModes = { worktree: "New worktree", checkout: "Existing checkout" };

export function NewThreadComposer({ initialProjectId }: { initialProjectId?: string }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const id = useId();
  const projects = view.status === "ready" ? view.snapshot.projects : [];
  const agentAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const initialProject =
    projects.find((item) => item.id === initialProjectId) ??
    (initialProjectId === undefined && projects.length === 1 ? projects[0] : undefined);

  const [projectId, setProjectId] = useState<string | null>(initialProject?.id ?? null);
  const [agentAccountId, setAgentAccountId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [staleMentions, setStaleMentions] = useState<string[]>([]);
  const [mode, setMode] = useState<"worktree" | "checkout">("worktree");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: string }>();
  const project = projects.find((item) => item.id === projectId);
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const [model, setModel] = useState<string | null>(null);
  const [traits, setTraits] = useState<ModelTraits>({ effort: null, fastMode: false });

  const accountsLoading = agentAccounts.some(
    (account) =>
      account.enabled && (!accountStatuses[account.id] || accountStatuses[account.id]?.loading),
  );

  const available = agentAccounts.filter((account) => {
    const load = accountStatuses[account.id];

    return account.enabled && !load?.loading && !load?.error && load?.status?.available;
  });

  const selectedAccount = agentAccounts.find((account) => account.id === agentAccountId);
  const selectedLoad = agentAccountId ? accountStatuses[agentAccountId] : undefined;
  const selectedStatus = selectedLoad?.status;
  const selectedLoading =
    agentAccountId === null ? accountsLoading : (selectedLoad?.loading ?? false);

  const disabledAccountMessage =
    selectedAccount && !selectedAccount.enabled
      ? "This account is disabled in Chef. Enable it in Provider settings before starting."
      : undefined;

  const subscriptionRequirement =
    selectedAccount &&
    selectedAccount.configDirectory !== null &&
    selectedStatus?.available &&
    (selectedStatus.authentication !== "ready" || selectedStatus.authKind !== "subscription")
      ? "Additional Claude profiles require a confirmed subscription. Sign in with Claude in Provider settings, then refresh providers."
      : undefined;

  const prerequisite =
    disabledAccountMessage ??
    (error?.field === "account"
      ? error.message
      : (selectedLoad?.error ??
        (selectedStatus && !selectedStatus.available
          ? (selectedStatus.message ??
            "This provider is unavailable. Install its native CLI, then refresh providers.")
          : (subscriptionRequirement ??
            (selectedStatus?.authentication === "required"
              ? (selectedStatus.message ??
                "Sign in to this profile in Provider settings, then refresh providers.")
              : selectedStatus?.authentication === "unknown"
                ? (selectedStatus.message ??
                  "Native authentication is unverified. Check this account's connection before starting.")
                : !selectedAccount && !accountsLoading
                  ? "Choose an available provider. Install or connect its native CLI, then refresh providers."
                  : undefined)))));

  const catalog = useAccountModels(selectedAccount?.id ?? null);
  const selectedModel =
    model === null ? catalog.default.model : catalog.all.find((item) => item.id === model);

  const startBlocked =
    subscriptionRequirement !== undefined || disabledAccountMessage !== undefined;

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

  useEffect(() => {
    if (model !== null && catalog.loaded && !selectedModel?.enabled) {
      setModel(null);
      setTraits({ effort: null, fastMode: false });
    }
  }, [model, catalog.loaded, selectedModel?.enabled]);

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
    const target =
      field === "account" ? document.getElementById(`${id}-account`) : fields.current[field];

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
    if (disabledAccountMessage) return fail(disabledAccountMessage, "account");
    if (!selectedAccount || !selectedStatus?.available || selectedLoad?.error || selectedLoading)
      return fail(
        selectedLoad?.error ??
          selectedStatus?.message ??
          "Choose an available provider. Refresh providers or open Provider settings.",
        "account",
      );

    if (subscriptionRequirement) return fail(subscriptionRequirement, "account");

    if (selectedStatus.authentication === "required")
      return fail(
        selectedStatus.message ??
          "Sign in to this profile in Provider settings, then refresh providers.",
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
        model,
        effort: traits.effort,
        fastMode: traits.fastMode,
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
    <section aria-label="New thread" className="m-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-6 text-center text-3xl font-semibold tracking-tight text-balance">
        What are we cooking today in{" "}
        <Select
          items={projects.map((item) => ({ value: item.id, label: item.name }))}
          value={projectId}
          disabled={busy || projects.length === 0}
          onValueChange={changeProject}
        >
          <InlineSelectTrigger
            ref={(element) => {
              fields.current.project = element;
            }}
            aria-label="Project"
            aria-invalid={error?.field === "project"}
            aria-describedby={error?.field === "project" ? `${id}-error` : undefined}
          >
            <SelectValue placeholder="a Project" />
          </InlineSelectTrigger>
          <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
            {projects.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>{" "}
        ?
      </h1>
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
        <PromptComposer
          value={prompt}
          onValueChange={changePrompt}
          repositories={project?.repositories ?? []}
          onSubmit={() => void submit()}
          formLabel="New thread"
          label="Prompt"
          placeholder="What would you like to work on? @ to mention a repository"
          rows={3}
          disabled={busy || view.status !== "ready"}
          blocked={startBlocked || selectedLoading}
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
          controls={
            <>
              <ModelSelector
                value={agentAccountId ? { agentAccountId, model } : null}
                onValueChange={(choice, entry) => {
                  setAgentAccountId(choice.agentAccountId);
                  setModel(choice.model);
                  setTraits((current) => supportedTraits(entry, current));
                  setError(undefined);
                }}
                placeholder={accountsLoading ? "Checking providers…" : "No available provider"}
                disabled={busy || available.length === 0}
                triggerProps={{
                  id: `${id}-account`,
                  "aria-invalid": error?.field === "account",
                  "aria-describedby": prerequisite ? `${id}-account-error` : undefined,
                }}
              />
              <ComposerControlSeparator />
              <TraitsControl
                model={selectedModel}
                value={traits}
                defaultEffort={model === null ? catalog.default.effort : null}
                onValueChange={setTraits}
                disabled={busy}
              />
              <DropdownMenu>
                <ComposerControl
                  render={<DropdownMenuTrigger />}
                  icon={mode === "worktree" ? <IconBranch /> : <IconFolder1 />}
                  chevron
                  disabled={busy}
                  aria-label={`Workspace: ${workspaceModes[mode]}`}
                >
                  {workspaceModes[mode]}
                </ComposerControl>
                <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-48">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Workspace</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={mode}
                      onValueChange={(value: "worktree" | "checkout") => setMode(value)}
                    >
                      <DropdownMenuRadioItem value="worktree" closeOnClick>
                        {workspaceModes.worktree}
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="checkout" closeOnClick>
                        {workspaceModes.checkout}
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
          submit={
            <>
              {busy && (
                <span role="status" className="text-xs text-muted-foreground">
                  Starting conversation…
                </span>
              )}
              <PromptSubmit
                label="Start conversation"
                busy={busy || selectedLoading}
                disabled={busy || selectedLoading || view.status !== "ready" || startBlocked}
              />
            </>
          }
        />
      )}
      {error?.field === "project" && (
        <Alert id={`${id}-error`} variant="destructive">
          <AlertTitle>Choose a Project</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      {projects.length > 0 && (
        <div className="mt-3 space-y-3">
          {project?.repositories.length === 0 && (
            <p className="text-sm text-muted-foreground">
              This Project has no repositories. Start without repository context.
            </p>
          )}
          {prerequisite && (
            <Alert id={`${id}-account-error`}>
              <AlertTitle>Provider needs attention</AlertTitle>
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
                    Refresh providers
                  </Button>
                  <Button variant="outline" size="sm" render={<Link to="/settings/accounts" />}>
                    Open Provider settings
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
        </div>
      )}
    </section>
  );
}
