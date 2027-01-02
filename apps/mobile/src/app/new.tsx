import type { ModelTraits } from "@chef/client-runtime/agent-models";
import { defaultTraits } from "@chef/client-runtime/agent-models";
import { pickHeadline } from "@chef/client-runtime/headline";
import { mentionedRepositoryId, type Project, threadApprovalMode } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useAttachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { modelLabel, traitsText, useModels } from "../model/models";
import { type MissionSeed, seedMission, takeSeed } from "../model/new-mission";
import { setPreferences, usePreferences } from "../model/preferences";
import { attachedId, emptyPrompt, type Prompt, trimmed, withFilesOnly } from "../model/prompt";
import { useRemote, useSend } from "../model/remote";
import {
  allows,
  environmentParam,
  liveProjects,
  useEnvironment,
  useEnvironments,
} from "../model/use-environments";
import {
  BranchRowView,
  NewMissionView,
  NoServerView,
  type WorkspaceMode,
  WorkspaceSheet,
} from "../screens/new-view";
import { Composer } from "../ui/composer";
import { Icon } from "../ui/icon";
import { ModelSheet } from "../ui/model-sheet";
import { type PickOption, PickSheet } from "../ui/pick-sheet";
import { ProjectIcon } from "../ui/project-icon";
import { toast, toastError } from "../ui/toast";

function BranchRow({
  environment,
  project,
  repository,
  existing,
  value,
  onChange,
}: {
  readonly environment: EnvironmentView;
  readonly project: Project;
  readonly repository: Project["repositories"][number];
  readonly existing: boolean;
  readonly value: string | undefined;
  readonly onChange: (branch: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const branches = useRemote(
    environment.key,
    { type: "repository-branches", projectId: project.id, repositoryId: repository.id },
    "repository-branches",
    { timeoutMs: 30_000 },
  );

  const listed = branches.value;
  const base = repository.baseBranch ?? listed?.defaultBranch ?? listed?.current;
  const shown =
    value ??
    (existing ? "Choose a branch" : (base ?? (branches.error ? "Unavailable" : "Loading…")));

  return (
    <>
      <BranchRowView
        title={project.repositories.length > 1 ? repository.name : existing ? "Branch" : "From"}
        branch={shown}
        onPress={() => setOpen(true)}
      />
      <PickSheet
        open={open}
        title={existing ? `Branch of ${repository.name}` : `Start ${repository.name} from`}
        search="Search branches"
        empty={branches.error ?? "Loading branches…"}
        value={value ?? (existing ? undefined : (base ?? undefined))}
        options={(listed?.branches ?? []).map((branch) => ({
          value: branch,
          label: branch,
          disabled: existing && listed?.checkedOut.includes(branch),
          detail:
            existing && listed?.checkedOut.includes(branch)
              ? "Already checked out elsewhere"
              : branch === listed?.defaultBranch
                ? "Default"
                : undefined,
        }))}
        onClose={() => setOpen(false)}
        onPick={onChange}
      />
    </>
  );
}

function startingServer(
  all: ReadonlyArray<EnvironmentView>,
  wanted: string | null | undefined,
): EnvironmentView | null {
  return (
    all.find((environment) => environment.key === wanted) ??
    all.find((environment) => environment.state === "connected") ??
    all[0] ??
    null
  );
}

export default function NewMissionScreen() {
  const params = useLocalSearchParams<{ server?: string; project?: string }>();
  const all = useEnvironments();
  const { destination } = usePreferences();
  const [seed] = useState<MissionSeed | null>(takeSeed);
  const [headline] = useState(() => pickHeadline(new Date(), Math.random()));
  const [serverKey, setServerKey] = useState(
    () => startingServer(all, seed?.server ?? params.server ?? destination?.server)?.key ?? null,
  );

  const environment = useEnvironment(serverKey);
  const projects = liveProjects(environment?.snapshot ?? null);
  const [chosenProject, setChosenProject] = useState<string | null | undefined>(() => {
    if (seed) return seed.projectId;
    if (params.project) return params.project === "none" ? null : params.project;

    return destination?.server === serverKey ? destination?.project : undefined;
  });

  const project =
    chosenProject === null
      ? null
      : (projects.find((entry) => entry.id === chosenProject) ??
        projects.find((entry) => entry.id === environment?.snapshot?.lastProjectId) ??
        (projects.length === 1 ? projects[0] : undefined) ??
        null);

  const [prompt, setPrompt] = useState(seed?.prompt ?? emptyPrompt);
  const [mode, setMode] = useState<WorkspaceMode>(seed?.branches ? "branch" : "worktree");
  const [bases, setBases] = useState<Readonly<Record<string, string>>>({});
  const [branches, setBranches] = useState<Readonly<Record<string, string>>>(seed?.branches ?? {});
  const [model, setModel] = useState<string | null>(null);
  const [traits, setTraits] = useState<ModelTraits>(defaultTraits);
  const [sheet, setSheet] = useState<"server" | "project" | "workspace" | "model" | null>(null);
  const attachments = useAttachments(serverKey);
  const catalog = useModels(environment);
  const { busy, send } = useSend(serverKey);
  const connected = environment?.state === "connected";
  const allowed = allows(environment, "operate");

  if (!environment) return <NoServerView onAdd={() => router.replace("/pair")} />;

  const mentioned = [
    ...new Set(prompt.mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
  ];

  const repositories = (project?.repositories ?? []).filter(
    (repository) => mentioned.length === 0 || mentioned.includes(repository.id),
  );

  const start = async (written: Prompt, away = false): Promise<boolean> => {
    const { account } = catalog;

    if (!account) {
      toastError("This server has no model account yet.");

      return false;
    }

    const missing =
      mode === "branch" ? repositories.find((repository) => !branches[repository.id]) : undefined;

    if (missing) {
      toastError(`Choose the branch to open for ${missing.name}.`);

      return false;
    }

    const chosen = (from: Readonly<Record<string, string>>) =>
      repositories.flatMap((repository) => {
        const branch = from[repository.id];

        return branch ? [{ repositoryId: repository.id, branch }] : [];
      });

    const { text, mentions } = trimmed(written);
    const reply = await send(
      {
        type: "start-mission",
        projectId: project?.id ?? null,
        agentAccountId: account.id,
        model,
        effort: traits.effort,
        effortAuto: traits.auto && catalog.hasClassifier,
        approvalMode: environment.snapshot
          ? threadApprovalMode(environment.snapshot.threadSettings)
          : "auto",
        mode: mode === "checkout" ? "checkout" : "worktree",
        prompt: text,
        context: attachments.contextOf(mentions),
        draftId: seed?.draftId && seed.projectId === project?.id ? seed.draftId : undefined,
        baseBranches: mode === "worktree" ? chosen(bases) : [],
        existingBranches: mode === "branch" ? chosen(branches) : [],
      },
      "mission-started",
      { timeoutMs: 120_000 },
    );

    if (!reply) return false;
    setPreferences({ destination: { server: environment.key, project: project?.id ?? null } });

    if (away) {
      toast("Mission started");

      return true;
    }

    router.dismissTo("/");
    router.push({
      pathname: "/env/[environmentId]/mission/[missionId]",
      params: { environmentId: environmentParam(environment), missionId: reply.missionId },
    });

    return true;
  };

  const choose = (key: string) => {
    if (key === serverKey) return;
    setServerKey(key);
    setChosenProject(undefined);
    setModel(null);
    setTraits(defaultTraits);
    setBases({});
    setBranches({});
    attachments.clear();
    setPrompt((current) => ({ text: withFilesOnly(current, []).text, mentions: [] }));
  };

  const serverOptions: ReadonlyArray<PickOption<string>> = all.map((entry) => ({
    value: entry.key,
    label: entry.label,
    detail: entry.state === "connected" ? "Connected" : "Not connected",
    disabled: entry.state !== "connected",
    media: <Icon icon={entry.platform === "linux" ? "server" : "laptop"} tone="mutedForeground" />,
  }));

  return (
    <NewMissionView
      headline={headline}
      server={environment.label}
      connected={connected}
      allowed={allowed}
      project={project?.name ?? null}
      projectIcon={<ProjectIcon project={project} />}
      mode={mode}
      onServer={all.length > 1 ? () => setSheet("server") : undefined}
      onProject={() => setSheet("project")}
      onWorkspace={
        project && project.repositories.length > 0 ? () => setSheet("workspace") : undefined
      }
      composer={
        <Composer
          environment={environment}
          projectId={project?.id ?? null}
          mission={null}
          prompt={prompt}
          onPrompt={setPrompt}
          attachments={attachments}
          tall
          autoFocus={!seed}
          placeholder="What would you like to work on?"
          model={[modelLabel(catalog, model), traitsText(traits)].filter(Boolean).join(" · ")}
          onModel={() => setSheet("model")}
          sending={busy}
          disabled={!connected || !allowed || busy}
          sendLabel="Start mission"
          onSend={() => void start(prompt)}
          onSendAway={async (written, original) => {
            if (await start(written, true)) return;
            seedMission({
              server: environment.key,
              projectId: project?.id ?? null,
              prompt: original,
            });
          }}
        />
      }
      branches={
        project && mode !== "checkout"
          ? repositories.map((repository) => (
              <BranchRow
                key={`${mode}:${repository.id}`}
                environment={environment}
                project={project}
                repository={repository}
                existing={mode === "branch"}
                value={(mode === "branch" ? branches : bases)[repository.id]}
                onChange={(branch) =>
                  (mode === "branch" ? setBranches : setBases)((current) => ({
                    ...current,
                    [repository.id]: branch,
                  }))
                }
              />
            ))
          : null
      }
      sheets={
        <>
          <PickSheet
            open={sheet === "server"}
            title="Server"
            options={serverOptions}
            value={environment.key}
            onClose={() => setSheet(null)}
            onPick={choose}
          />
          <PickSheet<string | null>
            open={sheet === "project"}
            title="Project"
            search="Search projects"
            options={[
              {
                value: null,
                label: "No project",
                detail: "Without any repository",
                media: <ProjectIcon project={null} />,
              },
              ...projects.map((entry) => ({
                value: entry.id,
                label: entry.name,
                detail: entry.repositories.map((repository) => repository.name).join(", "),
                media: <ProjectIcon project={entry} />,
              })),
            ]}
            value={project?.id ?? null}
            onClose={() => setSheet(null)}
            onPick={(id) => {
              setChosenProject(id);
              setPrompt((current) => ({
                text: current.text,
                mentions: current.mentions.filter(({ target }) => attachedId(target) !== undefined),
              }));
            }}
          />
          <WorkspaceSheet
            open={sheet === "workspace"}
            mode={mode}
            onClose={() => setSheet(null)}
            onMode={(next) => {
              setMode(next);
              setSheet(null);
            }}
          />
          <ModelSheet
            open={sheet === "model"}
            catalog={catalog}
            choice={{ model, traits }}
            onClose={() => setSheet(null)}
            onChange={(choice) => {
              setModel(choice.model);
              setTraits(choice.traits);
            }}
          />
        </>
      }
    />
  );
}
