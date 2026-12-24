import { mentionedRepositoryId, threadApprovalMode } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ComposerToasts } from "@chef/ui/components/composer";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectValue,
} from "@chef/ui/components/select";
import { createSheetHandle } from "@chef/ui/components/sheet";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconFolderAdd } from "@pixilui/icons/react/folder-add";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ProjectDrawer } from "../../../features/manage-project";
import {
  defaultTraits,
  ModelSelector,
  useAccountModels,
  usePlanLimit,
  type ModelTraits,
} from "../../../features/select-model";
import {
  desktop,
  localServerId,
  RequestError,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { useEnvironmentStore, usePageTab } from "../../../shared/model";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  sentValue,
  serverIndependentValue,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { ServerOffline } from "../../../shared/ui/server-offline";
import { PlanLimitToast } from "../../../widgets/conversation-toasts";
import { pickHeadline } from "../lib/headline";
import type { ComposerServer } from "../model/composer-server";
import { ServerSelect } from "./ServerSelect";
import { WorkspaceOptions, type WorkspaceMode } from "./WorkspaceOptions";

const seededVisits = new Set<string>();

const addProjectItem = "add-project";

export function NewMissionComposer({
  initialProjectId,
  destination,
}: {
  initialProjectId?: string | null;
  destination: ComposerServer;
}) {
  const { view, server, connectionLost } = useDesktopState();
  const { choices } = destination;
  const serverId = server?.id ?? localServerId;
  const unreachable = server !== null && connectionLost;
  const navigate = useNavigate();
  const tab = usePageTab();
  const visit = useLocation({ select: (location) => location.state.__TSR_key });
  const seededPrompt = useLocation({ select: (location) => location.state.newMissionPrompt });
  const seededMentions = useLocation({ select: (location) => location.state.newMissionMentions });
  const seededBranches = useLocation({ select: (location) => location.state.newMissionBranches });
  const seededDraftId = useLocation({ select: (location) => location.state.newMissionDraftId });
  const id = useId();
  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const agentAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const onlyProject = projects.length === 1 ? projects[0] : undefined;
  const lastProject =
    destination.lastProjectId === null
      ? undefined
      : (projects.find((item) => item.id === destination.lastProjectId) ??
        projects.find(
          (item) => view.status === "ready" && item.id === view.snapshot.lastProjectId,
        ) ??
        onlyProject);

  const initialProject =
    choices.length > 0 && (server !== null || initialProjectId === undefined)
      ? lastProject
      : (projects.find((item) => item.id === initialProjectId) ??
        (initialProjectId === undefined ? onlyProject : undefined));

  const [chosenProjectId, setProjectId] = useState<string | null | undefined>(undefined);
  const projectId = chosenProjectId === undefined ? (initialProject?.id ?? null) : chosenProjectId;
  const [agentAccountId, setAgentAccountId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(emptyComposerValue);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [mode, setMode] = useState<WorkspaceMode>("worktree");
  const [baseBranches, setBaseBranches] = useState<Readonly<Record<string, string>>>({});
  const [existingBranches, setExistingBranches] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [headline, setHeadline] = useState("");
  const [error, setError] = useState<{ message: string; field: string }>();
  const project = projects.find((item) => item.id === projectId);
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const [model, setModel] = useState<string | null>(null);
  const [traits, setTraits] = useState<ModelTraits>(defaultTraits);
  const [composedFor, setComposedFor] = useState(serverId);
  const [addProject] = useState(createSheetHandle);

  if (composedFor !== serverId) {
    setComposedFor(serverId);
    setProjectId(undefined);
    setAgentAccountId(null);
    setModel(null);
    setTraits(defaultTraits);
    setPrompt(serverIndependentValue);
    setAttachments([]);
    setDraftId(null);
    setBaseBranches({});
    setExistingBranches({});
    setError(undefined);
  }

  const mentions = promptContext(prompt, attachments).mentions;

  const mentionedRepositoryIds = [
    ...new Set(mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
  ];

  const preparedRepositoryIds =
    mentionedRepositoryIds.length > 0
      ? mentionedRepositoryIds
      : (project?.repositories.map((repository) => repository.id) ?? []);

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

  const providerPlace = server ? `on ${server.name}` : "in Settings → Models";
  const prerequisite =
    error?.field === "account"
      ? error.message
      : (selectedLoad?.error ??
        (selectedStatus && !selectedStatus.available
          ? (selectedStatus.message ??
            "This provider is unavailable. Refresh providers to try again.")
          : selectedStatus?.authentication === "required"
            ? (selectedStatus.message ??
              `Sign in to a model provider ${providerPlace}, then refresh providers.`)
            : selectedStatus?.authentication === "unknown"
              ? (selectedStatus.message ??
                "Sign-in is unverified. Check this account's connection before starting.")
              : !selectedAccount && !accountsLoading
                ? `Choose an available provider. Connect one ${providerPlace}, then refresh providers.`
                : undefined));

  const catalog = useAccountModels(selectedAccount?.id ?? null);
  const limit = usePlanLimit(selectedAccount?.id ?? null, model);
  const [choosingModel, setChoosingModel] = useState(false);
  const selectedModel =
    model === null ? catalog.default.model : catalog.all.find((item) => item.id === model);

  const current = useRef(true);
  const submitting = useRef(false);
  const fields = useRef<Record<string, HTMLElement | null>>({});
  const composer = useRef<PromptComposerHandle>(null);
  const restoreField = useRef<string | undefined>(undefined);
  const seeded = useRef<ComposerEditorValue | undefined>(undefined);

  useLayoutEffect(() => {
    setHeadline(pickHeadline(new Date(), Math.random()));
  }, []);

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

    const value = draft
      ? { text: draft.body, mentions: [] }
      : sentValue(seededPrompt ?? "", seededMentions ?? [], initialProject?.repositories ?? []);

    seeded.current = value;
    setPrompt(value);
    setExistingBranches(seededBranches ?? {});
    setMode((mode) => (seededBranches ? "branch" : mode === "branch" ? "worktree" : mode));
    setAttachments([]);
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  useEffect(() => {
    if (!document.activeElement?.closest('[role="tablist"]')) composer.current?.focus();
  }, [visit]);

  useEffect(() => {
    if (prompt !== seeded.current || document.activeElement?.closest('[role="tablist"]')) return;
    const frame = requestAnimationFrame(() => composer.current?.focusEnd());

    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  // SAFETY: every snapshot re-checks stale account statuses; unchanged accounts keep their identity, so the snapshot itself is the trigger.
  useEffect(() => {
    loadAccounts();
  }, [view, loadAccounts]);

  useEffect(() => {
    if (agentAccountId !== null) return;
    const initial =
      available.find(
        (account) => accountStatuses[account.id]?.status?.authentication === "ready",
      ) ?? (accountsLoading ? undefined : available[0]);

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
      setTraits(defaultTraits);
    }
  }, [model, catalog.loaded, selectedModel?.enabled]);

  function changeProject(value: string | null) {
    if (value === projectId) return;
    destination.hold();
    destination.rememberProject(value);
    setPrompt(projectIndependentValue);
    setProjectId(value);

    setDraftId(null);
    setBaseBranches({});
    setExistingBranches({});
    setError(undefined);
  }

  function changePrompt(value: ComposerEditorValue) {
    setPrompt(value);

    if (choices.length > 0 && value.text !== "") {
      destination.hold();
      setProjectId((current) => (current === undefined ? projectId : current));
    }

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
    if (unreachable) return fail(`${server.name} isn't connected.`);
    if (projectId !== null && !project)
      return fail(
        "This Project is no longer available. Choose another or start without one.",
        "project",
      );

    if (!selectedAccount || !selectedStatus?.available || selectedLoad?.error || selectedLoading)
      return fail(
        selectedLoad?.error ??
          selectedStatus?.message ??
          "Choose an available provider. Refresh providers or open Model settings.",
        "account",
      );

    if (selectedStatus.authentication === "required")
      return fail(
        selectedStatus.message ??
          `Sign in to a model provider ${providerPlace}, then refresh providers.`,
        "account",
      );

    if (!prompt.text.trim()) return fail("Describe what you would like the agent to work on.");
    if (prompt.text.length > 16384)
      return fail("Shorten your prompt to 16,384 characters or fewer.");

    const unchosen =
      mode === "branch" && project
        ? project.repositories.find(
            (repository) =>
              preparedRepositoryIds.includes(repository.id) && !existingBranches[repository.id],
          )
        : undefined;

    if (unchosen) return fail(`Choose the branch to open for ${unchosen.name}.`);

    const chosen = (branches: Readonly<Record<string, string>>) =>
      Object.entries(branches)
        .filter(([repositoryId]) => preparedRepositoryIds.includes(repositoryId))
        .map(([repositoryId, branch]) => ({ repositoryId, branch }));

    const context = promptContext(prompt, attachments);

    submitting.current = true;
    setBusy(true);
    setError(undefined);

    try {
      const response = await desktop.startMission({
        type: "start-mission",
        projectId: project?.id ?? null,
        agentAccountId: selectedAccount.id,
        mode: mode === "checkout" ? "checkout" : "worktree",
        prompt: prompt.text,
        context,
        draftId: draftId ?? undefined,
        model,
        effort: traits.effort,
        effortAuto: traits.auto && catalog.hasClassifier,
        approvalMode:
          view.status === "ready" ? threadApprovalMode(view.snapshot.threadSettings) : "auto",
        baseBranches: mode === "worktree" ? chosen(baseBranches) : [],
        existingBranches: mode === "branch" ? chosen(existingBranches) : [],
      });

      destination.rememberProject(project?.id ?? null);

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
        toast.success("Mission started", {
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
        {headline}{" "}
        {choices.length > 0 && (
          <>
            on{" "}
            <ServerSelect
              value={serverId}
              servers={choices}
              disabled={busy}
              onValueChange={destination.pick}
            />{" "}
          </>
        )}
        {project ? "in " : ""}
        <Select
          items={[
            { value: null, label: "No project" },
            ...projects.map((item) => ({ value: item.id, label: item.name })),
          ]}
          value={project ? project.id : null}
          disabled={busy}
          onValueChange={(value) => {
            if (value !== addProjectItem) return changeProject(value);
            destination.hold();
            addProject.open(null);
          }}
        >
          <InlineSelectTrigger
            ref={(element) => {
              fields.current.project = element;
            }}
            aria-label="Project"
            aria-invalid={error?.field === "project"}
            aria-describedby={error?.field === "project" ? `${id}-error` : undefined}
          >
            <SelectValue placeholder="outside a Project" />
          </InlineSelectTrigger>
          <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
            <SelectItem value={null}>No project</SelectItem>
            {projects.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
            {choices.length > 0 && (
              <>
                <SelectSeparator />
                <SelectItem value={addProjectItem} disabled={connectionLost}>
                  <IconFolderAdd aria-hidden="true" />
                  Add a project
                </SelectItem>
              </>
            )}
          </SelectContent>
        </Select>{" "}
        ?
      </h1>
      {choices.length > 0 && <ProjectDrawer handle={addProject} onCreated={changeProject} />}
      <ServerOffline description="Pick another server, or wait for this one to reconnect to start the mission." />
      <ComposerToasts className="mx-6">
        {limit && (
          <PlanLimitToast
            key="plan-limit"
            limit={limit}
            action={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setChoosingModel(true)}
              >
                Choose another model
              </Button>
            }
          />
        )}
      </ComposerToasts>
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
        placeholder="What would you like to work on? @ for agents and files, ! for issues and pull requests, / for skills"
        disabled={busy || view.status !== "ready"}
        blocked={selectedLoading}
        error={error?.field === "prompt" ? error.message : undefined}
        autoFocus
        controls={
          <ModelSelector
            value={agentAccountId ? { agentAccountId, model } : null}
            traits={traits}
            onValueChange={(choice, _entry, nextTraits) => {
              setAgentAccountId(choice.agentAccountId);
              setModel(choice.model);
              setTraits(nextTraits);
              destination.hold();
              setError(undefined);
            }}
            placeholder={accountsLoading ? "Checking providers…" : "No available provider"}
            disabled={busy || available.length === 0}
            open={choosingModel}
            onOpenChange={setChoosingModel}
            triggerProps={{
              id: `${id}-account`,
              "aria-invalid": error?.field === "account",
              "aria-describedby": prerequisite ? `${id}-account-error` : undefined,
            }}
          />
        }
        submit={
          <>
            {busy && (
              <span role="status" className="text-xs">
                <LoadingText>Starting mission…</LoadingText>
              </span>
            )}
            <PromptSubmit
              label="Start mission"
              busy={busy || selectedLoading}
              disabled={busy || selectedLoading || view.status !== "ready" || unreachable}
            />
          </>
        }
      />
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
            existingBranches={existingBranches}
            onExistingBranchChange={(repositoryId, branch) => {
              setExistingBranches((current) => ({ ...current, [repositoryId]: branch }));
              setError((current) => (current?.field === "prompt" ? undefined : current));
            }}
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
      <div className="mt-3 space-y-3">
        {project?.repositories.length === 0 && (
          <p className="text-sm text-muted-foreground">
            This Project has no repositories. Start without repository context.
          </p>
        )}
        {prerequisite && !unreachable && (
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
                {!server && (
                  <Button variant="outline" size="sm" render={<Link to="/settings/models" />}>
                    Open Model settings
                  </Button>
                )}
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
    </section>
  );
}
