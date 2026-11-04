import { type ApprovalMode, mentionedRepositoryId } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ComposerControlSeparator } from "@chef/ui/components/composer";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { ApprovalModeControl } from "../../../features/select-approval-mode";
import {
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
  type ModelTraits,
} from "../../../features/select-model";
import { PlanModeControl } from "../../../features/toggle-plan-mode";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { engineEnforcesApprovals, engineSupports } from "../../../shared/lib/engine-capabilities";
import { useEnvironmentStore, usePageTab } from "../../../shared/model";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { WorkspaceOptions, type WorkspaceMode } from "./WorkspaceOptions";

const seededVisits = new Set<string>();

export function NewMissionComposer({ initialProjectId }: { initialProjectId?: string }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const tab = usePageTab();
  const visit = useLocation({ select: (location) => location.state.__TSR_key });
  const seededPrompt = useLocation({ select: (location) => location.state.newMissionPrompt });
  const seededDraftId = useLocation({ select: (location) => location.state.newMissionDraftId });
  const id = useId();
  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const agentAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const initialProject =
    projects.find((item) => item.id === initialProjectId) ??
    (initialProjectId === undefined && projects.length === 1 ? projects[0] : undefined);

  const [chosenProjectId, setProjectId] = useState<string | null>(null);
  const projectId = chosenProjectId ?? initialProject?.id ?? null;
  const [agentAccountId, setAgentAccountId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(emptyComposerValue);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [mode, setMode] = useState<WorkspaceMode>("worktree");
  const [baseBranches, setBaseBranches] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: string }>();
  const project = projects.find((item) => item.id === projectId);
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const [model, setModel] = useState<string | null>(null);
  const [traits, setTraits] = useState<ModelTraits>({ effort: null, fastMode: false });
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>("auto");
  const [planMode, setPlanMode] = useState(false);

  const mentionedRepositoryIds = [
    ...new Set(
      promptContext(prompt, attachments).mentions.flatMap(
        ({ target }) => mentionedRepositoryId(target) ?? [],
      ),
    ),
  ];

  const preparedRepositoryIds =
    mentionedRepositoryIds.length > 0
      ? mentionedRepositoryIds
      : (project?.repositories.map((repository) => repository.id) ?? []);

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

  const current = useRef(true);
  const submitting = useRef(false);
  const fields = useRef<Record<string, HTMLElement | null>>({});
  const composer = useRef<PromptComposerHandle>(null);
  const restoreField = useRef<string | undefined>(undefined);

  useEffect(() => {
    current.current = true;

    return () => {
      current.current = false;
    };
  }, []);

  useEffect(() => {
    const draft =
      view.status === "ready" && seededDraftId !== undefined
        ? view.snapshot.drafts.find((item) => item.id === seededDraftId)
        : undefined;

    if ((seededPrompt === undefined && !draft) || !visit || seededVisits.has(visit)) return;
    seededVisits.add(visit);
    setProjectId(initialProject?.id ?? null);
    setDraftId(draft && draft.projectId === initialProject?.id ? draft.id : null);
    setPrompt({ text: draft?.body ?? seededPrompt ?? "", mentions: [] });

    setAttachments([]);
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  useEffect(() => {
    if (!document.activeElement?.closest('[role="tablist"]')) composer.current?.focus();
  }, [visit]);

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
    setPrompt(projectIndependentValue);
    setProjectId(value);
    setDraftId(null);
    setBaseBranches({});
    setError(undefined);
  }

  function changePrompt(value: ComposerEditorValue) {
    setPrompt(value);
    setError((current) => (current?.field === "prompt" ? undefined : current));
  }

  function focusField(field: string) {
    const target =
      field === "account" ? document.getElementById(`${id}-account`) : fields.current[field];

    target?.focus();

    if (!target || document.activeElement !== target) composer.current?.focus();
  }

  function fail(message: string, field = "prompt") {
    const input = field === "project" || field === "account" ? field : "prompt";
    setError({ message, field: input });

    if (submitting.current) restoreField.current = input;
    else focusField(input);
  }

  async function submit() {
    if (submitting.current) return;
    if (!project) return fail("Choose a Project before starting a thread.", "project");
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

    if (!prompt.text.trim()) return fail("Describe what you would like the agent to work on.");
    if (prompt.text.length > 16384)
      return fail("Shorten your prompt to 16,384 characters or fewer.");

    submitting.current = true;
    setBusy(true);
    setError(undefined);

    try {
      const response = await desktop.startMission({
        type: "start-mission",
        projectId: project.id,
        agentAccountId: selectedAccount.id,
        mode,
        prompt: prompt.text,
        context: promptContext(prompt, attachments),
        draftId: draftId ?? undefined,
        model,
        effort: traits.effort,
        fastMode: traits.fastMode,
        approvalMode: engineEnforcesApprovals(selectedAccount) ? approvalMode : "auto",
        planMode: planMode && engineSupports(selectedAccount, "approvals.planMode"),
        baseBranches:
          mode === "worktree"
            ? Object.entries(baseBranches)
                .filter(([repositoryId]) => preparedRepositoryIds.includes(repositoryId))
                .map(([repositoryId, branch]) => ({ repositoryId, branch }))
            : [],
      });

      if (current.current)
        await navigate({
          to: "/missions/$missionId",
          params: { missionId: response.missionId },
          state: tab ? { replacesTab: tab } : undefined,
        });
      else {
        setPrompt(emptyComposerValue);
        setAttachments([]);
        setDraftId(null);
        toast.success("Thread started", {
          action: {
            label: "Open",
            onClick: () =>
              void navigate({
                to: "/missions/$missionId",
                params: { missionId: response.missionId },
              }),
          },
        });
      }
    } catch (failure) {
      fail(userMessage(failure), failure instanceof RequestError ? failure.field : undefined);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-label="New mission" className="relative mx-auto w-full max-w-3xl px-6 pt-52 pb-6">
      <h1 className="mb-6 text-center text-3xl font-semibold tracking-tight text-balance text-shadow-sm text-shadow-background">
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
          ref={composer}
          value={prompt}
          onValueChange={changePrompt}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          projectId={project?.id ?? null}
          missionId={null}
          agentAccountId={selectedAccount?.id ?? null}
          repositories={project?.repositories ?? []}
          onSubmit={() => void submit()}
          formLabel="New mission"
          label="Prompt"
          placeholder="What would you like to work on? @ for repositories and files, / for skills"
          disabled={busy || view.status !== "ready"}
          blocked={startBlocked || selectedLoading}
          error={error?.field === "prompt" ? error.message : undefined}
          autoFocus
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
              {engineEnforcesApprovals(selectedAccount) && (
                <ApprovalModeControl
                  value={approvalMode}
                  onValueChange={setApprovalMode}
                  disabled={busy}
                />
              )}
              {engineSupports(selectedAccount, "approvals.planMode") && (
                <PlanModeControl value={planMode} onValueChange={setPlanMode} disabled={busy} />
              )}
            </>
          }
          submit={
            <>
              {busy && (
                <span role="status" className="text-xs">
                  <ThinkingShimmer>Starting thread…</ThinkingShimmer>
                </span>
              )}
              <PromptSubmit
                label="Start thread"
                busy={busy || selectedLoading}
                disabled={busy || selectedLoading || view.status !== "ready" || startBlocked}
              />
            </>
          }
        />
      )}
      {project && project.repositories.length > 0 && (
        <div className="mx-6 rounded-b-2xl border border-t-0 border-border/80 bg-muted/40 px-2 py-1 dark:border-border dark:bg-input/10">
          <WorkspaceOptions
            project={project}
            repositoryIds={preparedRepositoryIds}
            mode={mode}
            onModeChange={setMode}
            baseBranches={baseBranches}
            onBaseBranchChange={(repositoryId, branch) =>
              setBaseBranches((current) => ({ ...current, [repositoryId]: branch }))
            }
            disabled={busy}
          />
        </div>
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
          {selectedStatus?.authentication === "ready" && selectedStatus.authKind === "unknown" && (
            <p className="text-sm text-muted-foreground">Billing is unverified for this account.</p>
          )}
        </div>
      )}
    </section>
  );
}
