import { plural } from "@chef/client-runtime/plural";
import type { Project } from "@chef/domain";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { ServerPageScreen } from "../../../settings/server-page";
import { IconButton } from "../../../ui/controls";
import { Empty } from "../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../ui/list";
import { ProjectIcon } from "../../../ui/project-icon";

export default function ProjectsScreen() {
  return (
    <ServerPageScreen
      title="Projects"
      actions={({ editable }) =>
        editable ? (
          <IconButton
            icon="add"
            label="New project"
            onPress={() => router.push("/settings/project-add")}
          />
        ) : null
      }
    >
      {({ snapshot }) => {
        const live = snapshot.projects.filter((project) => project.archivedAt === null);
        const archived = snapshot.projects.filter((project) => project.archivedAt !== null);
        const row = (project: Project) => {
          const missions = snapshot.missions.filter(
            (mission) => mission.projectId === project.id && mission.archivedAt === null,
          ).length;

          return (
            <Row
              key={project.id}
              media={<ProjectIcon project={project} />}
              title={project.name}
              detail={[
                project.repositories.map((repository) => repository.name).join(", ") ||
                  "No repositories",
                plural(missions, "mission"),
              ].join(" · ")}
              trail="forward"
              onPress={() =>
                router.push({
                  pathname: "/settings/projects/[projectId]",
                  params: { projectId: project.id },
                })
              }
            />
          );
        };

        return (
          <>
            {live.length === 0 ? (
              <Empty
                icon="folder-open"
                title="No projects yet"
                detail="A project groups the repositories behind one product."
              />
            ) : (
              <>
                <View style={styles.gap} />
                <Group>{live.map(row)}</Group>
              </>
            )}
            {archived.length > 0 ? (
              <>
                <SectionHeader title="Archived" count={archived.length} />
                <Group>{archived.map(row)}</Group>
              </>
            ) : null}
          </>
        );
      }}
    </ServerPageScreen>
  );
}

const styles = StyleSheet.create({ gap: { height: 6 } });
