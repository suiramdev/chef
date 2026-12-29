import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ProjectRowView, ProjectsView } from "../../../../src/screens/settings/projects/index-view";
import { ProjectIconView } from "../../../../src/ui/project-icon-view";

const openRecipes = fn();

const meta = {
  title: "Screens/Settings/Projects",
  component: ProjectsView,
  args: {
    empty: false,
    children: [
      <ProjectRowView
        key="recipes"
        name="Recipes"
        icon={<ProjectIconView forge="github" />}
        repositories="recipes, recipes-api"
        missions={3}
        onPress={openRecipes}
      />,
      <ProjectRowView
        key="notes"
        name="Notes"
        icon={<ProjectIconView empty />}
        repositories=""
        missions={1}
        onPress={fn()}
      />,
    ],
  },
} satisfies Meta<typeof ProjectsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Projects: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("No repositories · 1 mission")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Recipes/ }));
    await expect(openRecipes).toHaveBeenCalled();
  },
};

export const WithArchived: Story = {
  args: {
    archivedCount: 1,
    archived: (
      <ProjectRowView
        name="Old website"
        icon={<ProjectIconView forge="gitlab" />}
        repositories="website"
        missions={0}
        onPress={fn()}
      />
    ),
  },
};

export const NoProjects: Story = { args: { empty: true, children: undefined } };
