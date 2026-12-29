import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ArchivedProjectsLink,
  FoundProjects,
  NewProjectButton,
  NoProjects,
  ProjectListView,
  ProjectRow,
  ProjectsSettingsView,
} from "../../../../src/renderer/pages/settings/ui/ProjectsSettingsView";

const search = fn();

const rows = (
  <ProjectListView label="Projects">
    <ProjectRow
      projectId="chef"
      name="Chef"
      summary="2 repositories · 4 missions"
      icon={<IconKnowledge />}
    />
    <ProjectRow
      projectId="website"
      name="Website"
      summary="1 repository · 1 mission"
      icon={<IconKnowledge />}
    />
  </ProjectListView>
);

const meta = {
  title: "Settings/Projects settings",
  component: ProjectsSettingsView,
  args: {
    newProject: <NewProjectButton />,
    children: (
      <>
        <FoundProjects searchable={false} query="" onQueryChange={fn()}>
          {rows}
        </FoundProjects>
        <ArchivedProjectsLink count={1} />
      </>
    ),
  },
} satisfies Meta<typeof ProjectsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Projects: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Chef" })).toHaveAccessibleDescription(
      "2 repositories · 4 missions",
    );
  },
};

export const Searchable: Story = {
  args: {
    children: (
      <FoundProjects searchable query="" onQueryChange={search}>
        {rows}
      </FoundProjects>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search projects" }), "w");
    await expect(search).toHaveBeenCalledWith("w");
  },
};

export const NoMatch: Story = {
  args: { children: <FoundProjects searchable query="mobile" onQueryChange={fn()} /> },
};

export const Empty: Story = {
  args: { newProject: undefined, children: <NoProjects newProject={<NewProjectButton />} /> },
};
