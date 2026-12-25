import type { Delegation, StartedMission } from "@chef/client-runtime/thread-projection";
import { router } from "expo-router";
import { ScrollView } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { environmentParam } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import type { ThreadState } from "../model/use-thread";
import { Empty } from "../ui/feedback";
import { PlainRows, Row, SectionHeader } from "../ui/list";
import { RunState } from "../ui/transcript";

export type Work = {
  readonly missions: ReadonlyArray<StartedMission>;
  readonly subagents: ReadonlyArray<Delegation>;
  readonly delegated: ReadonlyArray<Delegation>;
};

export function workOf(thread: Pick<ThreadState, "entries">): Work {
  const folded = thread.entries.flatMap((entry) =>
    entry.kind === "activity"
      ? entry.steps.flatMap((step) => (step.kind === "entry" ? [step.entry] : []))
      : entry.kind === "delegation" || entry.kind === "started-mission"
        ? [entry]
        : [],
  );

  const runs = folded.flatMap((entry) => (entry.kind === "delegation" ? [entry] : []));

  return {
    missions: folded.flatMap((entry) => (entry.kind === "started-mission" ? [entry] : [])),
    subagents: runs.filter((run) => run.subagent),
    delegated: runs.filter((run) => !run.subagent),
  };
}

export const workCount = ({ missions, subagents, delegated }: Work): number =>
  missions.length + subagents.length + delegated.length;

export function MissionActivityTab({
  environment,
  missionId,
  work,
}: {
  readonly environment: EnvironmentView;
  readonly missionId: string;
  readonly work: Work;
}) {
  const { snapshot } = environment;

  if (workCount(work) === 0)
    return (
      <Empty
        icon="subagent"
        title="Nothing handed off yet"
        detail="Sub-agents and missions the agent starts show up here."
      />
    );

  const runs = (title: string, list: ReadonlyArray<Delegation>) =>
    list.length === 0 ? null : (
      <>
        <SectionHeader title={title} count={list.length} />
        <PlainRows>
          {list.map((run) => (
            <Row
              key={run.id}
              icon={run.subagent ? "subagent" : "handoff"}
              title={run.mission}
              control={<RunState status={run.status} />}
              trail="forward"
              onPress={() =>
                router.push({
                  pathname: "/env/[environmentId]/mission/[missionId]/run",
                  params: {
                    environmentId: environmentParam(environment),
                    missionId,
                    runId: run.id,
                  },
                })
              }
            />
          ))}
        </PlainRows>
      </>
    );

  return (
    <ScrollView>
      {work.missions.length > 0 ? (
        <>
          <SectionHeader title="Started missions" count={work.missions.length} />
          <PlainRows>
            {work.missions.map((started) => {
              const mission = snapshot?.missions.find((entry) => entry.id === started.missionId);
              const activity = snapshot?.activity.find(
                (entry) => entry.missionId === started.missionId,
              );

              return (
                <Row
                  key={started.id}
                  icon="git-fork"
                  title={mission?.name ?? "Deleted mission"}
                  control={
                    mission ? <RunState status={activity?.status ?? "completed"} /> : undefined
                  }
                  trail={mission ? "open" : undefined}
                  onPress={
                    mission
                      ? () => openMission(environmentParam(environment), mission.id)
                      : undefined
                  }
                />
              );
            })}
          </PlainRows>
        </>
      ) : null}
      {runs("Sub-agents", work.subagents)}
      {runs("Delegated missions", work.delegated)}
    </ScrollView>
  );
}
