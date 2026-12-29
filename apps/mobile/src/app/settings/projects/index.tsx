import type { Project } from "@chef/domain";
import { router } from "expo-router";

import { ProjectRowView, ProjectsView } from "../../../screens/settings/projects/index-view";
import { ServerPageScreen } from "../../../settings/server-page";
import { IconButton } from "../../../ui/controls";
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
            <ProjectRowView
              key={project.id}
              icon={<ProjectIcon project={project} />}
              name={project.name}
              repositories={project.repositories.map((repository) => repository.name).join(", ")}
              missions={missions}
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
          <ProjectsView
            empty={live.length === 0}
            archived={archived.map(row)}
            archivedCount={archived.length}
          >
            {live.map(row)}
          </ProjectsView>
        );
      }}
    </ServerPageScreen>
  );
}
