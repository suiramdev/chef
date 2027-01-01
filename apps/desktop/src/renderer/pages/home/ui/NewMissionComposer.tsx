import { defaultTraits, type ModelTraits } from "@chef/client-runtime/agent-models";
import { pickHeadline } from "@chef/client-runtime/headline";
import { sentValue } from "@chef/client-runtime/mentions";
import {
  mentionedRepositoryId,
  projectApprovalMode,
  projectMissionMode,
  threadApprovalMode,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { ComposerToasts } from "@chef/ui/components/composer";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { createSheetHandle } from "@chef/ui/components/sheet";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ProjectDrawer } from "../../../features/manage-project";
import {
  ModelSelector,
  useAccountModels,
  usePlanLimit,
  useProjectModel,
} from "../../../features/select-model";
import { useSetupStore } from "../../../features/setup";
import {
  desktop,
  localServerId,
  RequestError,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { useEnvironmentStore, usePageTab, useUnsent } from "../../../shared/model";
import {
  emptyComposerValue,
  noAttachments,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  serverIndependentValue,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { ServerOffline } from "../../../shared/ui/server-offline";
import { PlanLimitToast } from "../../../widgets/conversation-toasts";
import type { ComposerServer } from "../model/composer-server";
import {
  NewMissionComposerView,
  NewMissionNote,
  ProjectApprovals,
  ProjectOption,
  ProjectProblem,
  ProjectSelectView,
  ProviderProblem,
  StartingMission,
  WorkspaceTray,
} from "./NewMissionComposerView";
import { ServerSelect } from "./ServerSelect";
import { WorkspaceOptions } from "./WorkspaceOptions";
import type { WorkspaceMode } from "./WorkspaceOptionsView";

const seededVisits = new Set<string>();

export function NewMissionComposer({
  initialProjectId,
  destination,
  firstMission = false,
}: {
  initialProjectId?: string | null;
  destination: ComposerServer;
  firstMission?: boolean;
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
  const seededFindings = useLocation({ select: (location) => location.state.newMissionFindings });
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
  const [ownAccountId, setAgentAccountId] = useState<string | null>(null);
  const [prompt, setPrompt] = useUnsent("new-mission", emptyComposerValue);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [attachments, setAttachments] = useUnsent("new-mission:attachments", noAttachments);
  const [chosenMode, setMode] = useState<WorkspaceMode | null>(null);
  const [baseBranches, setBaseBranches] = useState<Readonly<Record<string, string>>>({});
  const [existingBranches, setExistingBranches] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [headline, setHeadline] = useState("");
  const [error, setError] = useState<{ message: string; field: string }>();
  const project = projects.find((item) => item.id === projectId);
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const [ownModel, setModel] = useState<string | null>(null);
  const [ownTraits, setTraits] = useState<ModelTraits>(defaultTraits);
  const [modelPicked, setModelPicked] = useState(false);
  const mode = chosenMode ?? projectMissionMode(project);
  const projectApproval = projectApprovalMode(project);
  const projectModel = project?.missionDefaults?.model ?? null;
  const projectModelState = useProjectModel(modelPicked ? null : projectModel);
  const missingModel =
    projectModelState?.status === "unavailable" ? projectModelState.name : undefined;

  const applied = projectModelState && missingModel === undefined ? projectModel : null;
  const agentAccountId = applied?.agentAccountId ?? ownAccountId;
  const model = applied?.model ?? ownModel;
  const traits =
    applied === null
      ? ownTraits
      : projectModelState?.status === "ready"
        ? projectModelState.traits
        : { effort: applied.effort, auto: applied.effortAuto };

  const [composedFor, setComposedFor] = useState(serverId);
  const [addProject] = useState(createSheetHandle);
  const openSetup = useSetupStore((state) => state.open);

  if (composedFor !== serverId) {
    setComposedFor(serverId);
    setProjectId(undefined);
    setAgentAccountId(null);
    setModel(null);
    setTraits(defaultTraits);
    setModelPicked(false);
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
    projectModelState?.status === "loading" ||
    (agentAccountId === null ? accountsLoading : (selectedLoad?.loading ?? false));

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
    setMode((mode) => (seededBranches ? "branch" : mode === "branch" ? null : mode));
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
    if (ownAccountId !== null) return;
    const initial =
      available.find(
        (account) => accountStatuses[account.id]?.status?.authentication === "ready",
      ) ?? (accountsLoading ? undefined : available[0]);

    if (initial) setAgentAccountId(initial.id);
  }, [ownAccountId, accountsLoading, available, accountStatuses]);

  useEffect(() => {
    if (!busy && restoreField.current) {
      focusField(restoreField.current);
      restoreField.current = undefined;
    }
  }, [busy, error]);

  useEffect(() => {
    if (modelPicked && model !== null && catalog.loaded && !selectedModel?.enabled) {
      setModel(null);
      setTraits(defaultTraits);
    }
  }, [modelPicked, model, catalog.loaded, selectedModel?.enabled]);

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
          projectApproval ??
          (view.status === "ready" ? threadApprovalMode(view.snapshot.threadSettings) : "auto"),
        baseBranches: mode === "worktree" ? chosen(baseBranches) : [],
        existingBranches: mode === "branch" ? chosen(existingBranches) : [],
      });

      destination.rememberProject(project?.id ?? null);

      if (seededFindings && serverId === localServerId)
        void desktop
          .aiReview({
            type: "assign-ai-findings",
            missionId: response.missionId,
            ...seededFindings,
          })
          .catch((failure) =>
            toast.error("The AI review doesn’t show this mission", {
              description: userMessage(failure),
            }),
          );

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
    <NewMissionComposerView
      headline={headline}
      server={
        choices.length > 0 && (
          <ServerSelect
            value={serverId}
            servers={choices}
            disabled={busy}
            onValueChange={destination.pick}
          />
        )
      }
      inProject={project !== undefined}
      project={
        <ProjectSelectView
          ref={(element) => {
            fields.current.project = element;
          }}
          value={project ? project.id : null}
          name={project?.name}
          disabled={busy}
          errorId={error?.field === "project" ? `${id}-error` : undefined}
          addable={choices.length > 0}
          addDisabled={connectionLost}
          onValueChange={changeProject}
          onAdd={() => {
            destination.hold();
            addProject.open(null);
          }}
        >
          {projects.map((item) => (
            <ProjectOption key={item.id} value={item.id} name={item.name} />
          ))}
        </ProjectSelectView>
      }
      composer={
        <>
          {choices.length > 0 && <ProjectDrawer handle={addProject} onCreated={changeProject} />}
          <ServerOffline description="Pick another server, or wait for this one to reconnect to start the mission." />
          <ComposerToasts className="mx-6">
            {limit && (
              <PlanLimitToast
                key="plan-limit"
                text={limit.text}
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
            placeholder="What would you like to work on? @ for agents and files, # for issues, ! for pull requests, / for skills and connectors"
            disabled={busy || view.status !== "ready"}
            blocked={selectedLoading}
            error={error?.field === "prompt" ? error.message : undefined}
            autoFocus
            controls={
              <>
                <ModelSelector
                  value={agentAccountId ? { agentAccountId, model } : null}
                  traits={traits}
                  onValueChange={(choice, _entry, nextTraits) => {
                    setAgentAccountId(choice.agentAccountId);
                    setModel(choice.model);
                    setTraits(nextTraits);
                    setModelPicked(true);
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
                {projectApproval && <ProjectApprovals mode={projectApproval} />}
              </>
            }
            submit={
              <>
                {busy && <StartingMission />}
                <PromptSubmit
                  label="Start mission"
                  busy={busy || selectedLoading}
                  disabled={busy || selectedLoading || view.status !== "ready" || unreachable}
                />
              </>
            }
          />
        </>
      }
      notes={
        <>
          {project?.repositories.length === 0 && (
            <NewMissionNote>
              This Project has no repositories. Start without repository context.
            </NewMissionNote>
          )}
          {missingModel !== undefined && (
            <NewMissionNote>
              {`This project's model, ${missingModel}, isn't available. The mission starts with the model shown above instead.`}
            </NewMissionNote>
          )}
          {prerequisite && !unreachable && (
            <ProviderProblem
              id={`${id}-account-error`}
              message={prerequisite}
              refreshing={busy || selectedLoading}
              local={!server}
              onConnect={firstMission && !server ? () => openSetup("provider") : undefined}
              onRefresh={() => {
                setError((current) => (current?.field === "account" ? undefined : current));
                refreshAccounts();
              }}
            />
          )}
          {selectedStatus?.authKind === "api-key" && (
            <NewMissionNote>API billing applies to this account.</NewMissionNote>
          )}
          {selectedStatus?.authentication === "ready" && selectedStatus.authKind === "unknown" && (
            <NewMissionNote>Billing is unverified for this account.</NewMissionNote>
          )}
        </>
      }
    >
      {project && project.repositories.length > 0 && (
        <WorkspaceTray>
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
        </WorkspaceTray>
      )}
      {error?.field === "project" && <ProjectProblem id={`${id}-error`} message={error.message} />}
    </NewMissionComposerView>
  );
}
