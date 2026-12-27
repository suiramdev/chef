import type { ModelTraits } from "@chef/client-runtime/agent-models";
import { defaultTraits } from "@chef/client-runtime/agent-models";
import { pickHeadline } from "@chef/client-runtime/headline";
import { mentionedRepositoryId, type Project, threadApprovalMode } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useAttachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { modelLabel, traitsText, useModels } from "../model/models";
import { type MissionSeed, takeSeed } from "../model/new-mission";
import { setPreferences, usePreferences } from "../model/preferences";
import { attachedId, emptyPrompt, trimmed, withFilesOnly } from "../model/prompt";
import { useRemote, useSend } from "../model/remote";
import {
  allows,
  environmentParam,
  liveProjects,
  useEnvironment,
  useEnvironments,
} from "../model/use-environments";
import { Composer } from "../ui/composer";
import { Button } from "../ui/controls";
import { Banner, Empty } from "../ui/feedback";
import { Icon } from "../ui/icon";
import { Group, Row, SectionHeader } from "../ui/list";
import { ModelSheet } from "../ui/model-sheet";
import { type PickOption, PickSheet } from "../ui/pick-sheet";
import { ProjectIcon } from "../ui/project-icon";
import { goBack, NavBar, Screen } from "../ui/screen";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toastError } from "../ui/toast";

type Mode = "worktree" | "branch" | "checkout";

const modes: ReadonlyArray<{ id: Mode; label: string; detail: string }> = [
  {
    id: "worktree",
    label: "New worktree",
    detail: "Its own copy and branch. Nothing else changes.",
  },
  { id: "branch", label: "Existing branch", detail: "A worktree on a branch you pick" },
  {
    id: "checkout",
    label: "Existing checkout",
    detail: "Works in the folder already open on the server",
  },
];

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
      <Row
        title={project.repositories.length > 1 ? repository.name : existing ? "Branch" : "From"}
        media={<View style={styles.indent} />}
        value={shown}
        trail="choose"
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
  const [mode, setMode] = useState<Mode>(seed?.branches ? "branch" : "worktree");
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

  if (!environment)
    return (
      <Screen modal header={<NavBar title="New mission" close />}>
        <Empty
          icon="server"
          title="No server yet"
          detail="Pair this phone with a computer running Chef first."
          action={<Button label="Add a server" onPress={() => router.replace("/pair")} />}
        />
      </Screen>
    );

  const mentioned = [
    ...new Set(prompt.mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
  ];

  const repositories = (project?.repositories ?? []).filter(
    (repository) => mentioned.length === 0 || mentioned.includes(repository.id),
  );

  const start = async () => {
    const { account } = catalog;

    if (!account) {
      toastError("This server has no model account yet.");

      return;
    }

    const missing =
      mode === "branch" ? repositories.find((repository) => !branches[repository.id]) : undefined;

    if (missing) {
      toastError(`Choose the branch to open for ${missing.name}.`);

      return;
    }

    const chosen = (from: Readonly<Record<string, string>>) =>
      repositories.flatMap((repository) => {
        const branch = from[repository.id];

        return branch ? [{ repositoryId: repository.id, branch }] : [];
      });

    const { text, mentions } = trimmed(prompt);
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

    if (!reply) return;
    setPreferences({ destination: { server: environment.key, project: project?.id ?? null } });

    router.dismissTo("/");
    router.push({
      pathname: "/env/[environmentId]/mission/[missionId]",
      params: { environmentId: environmentParam(environment), missionId: reply.missionId },
    });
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
    <Screen modal header={<NavBar title="New mission" close onBack={() => goBack()} />}>
      <Txt variant="display" accessibilityRole="header" style={styles.headline}>
        {headline}?
      </Txt>
      {connected ? null : (
        <View style={styles.banner}>
          <Banner
            icon="server-off"
            title={`${environment.label} isn’t connected`}
            detail="Pick another server, or wait for this one."
          />
        </View>
      )}
      {connected && !allowed ? (
        <View style={styles.banner}>
          <Banner
            icon="lock"
            title="This phone can only read"
            detail={`Pair it again with Operate access to start missions on ${environment.label}.`}
          />
        </View>
      ) : null}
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
        onSend={() => void start()}
      />
      <View style={styles.gap} />
      <Group>
        {all.length > 1 ? (
          <Row
            icon="laptop"
            title="Server"
            value={environment.label}
            trail="choose"
            onPress={() => setSheet("server")}
          />
        ) : null}
        <Row
          media={<ProjectIcon project={project} />}
          title="Project"
          value={project?.name ?? "No project"}
          trail="choose"
          onPress={() => setSheet("project")}
        />
        {project && project.repositories.length > 0 ? (
          <Row
            icon="git-branch"
            title="Workspace"
            value={modes.find(({ id }) => id === mode)?.label}
            trail="choose"
            onPress={() => setSheet("workspace")}
          />
        ) : null}
        {project && mode !== "checkout"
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
          : null}
      </Group>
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
      <Sheet open={sheet === "workspace"} title="Workspace" onClose={() => setSheet(null)}>
        <Group>
          {modes.map(({ id, label, detail }) => (
            <Row
              key={id}
              title={label}
              detail={detail}
              trail={mode === id ? "check" : undefined}
              onPress={() => {
                setMode(id);
                setSheet(null);
              }}
            />
          ))}
        </Group>
        <SectionHeader title="" />
      </Sheet>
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  headline: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  banner: { paddingHorizontal: 16, paddingBottom: 8 },
  gap: { height: 14 },
  indent: { width: 22 },
});
