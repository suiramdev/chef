import { IconFolders } from "@pixilui/icons/react/folders";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AddedProjectsView,
  AddedProjectView,
  PreviewProjectView,
  ProjectFormView,
} from "../../../../src/renderer/pages/onboarding/ui/ProjectStepView";

const meta = {
  title: "Onboarding/Project",
  component: AddedProjectsView,
  subcomponents: { AddedProjectView, PreviewProjectView, ProjectFormView },
  args: {
    onAdd: fn(),
    children: (
      <AddedProjectView
        icon={<IconFolders />}
        name="cookbook"
        repositories="cookbook, pantry-api"
      />
    ),
  },
} satisfies Meta<typeof AddedProjectsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Added: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add another project" }));
    await expect(args.onAdd).toHaveBeenCalled();
  },
};

export const Cloning: Story = {
  render: () => (
    <ProjectFormView
      id="project"
      busy
      progress="Cloning. A large repository can take a few minutes."
      onSubmit={fn()}
    >
      <PreviewProjectView name="cookbook" />
    </ProjectFormView>
  ),
};

export const Failed: Story = {
  render: () => (
    <ProjectFormView
      id="project"
      busy={false}
      error="This folder isn’t a Git repository."
      onSubmit={fn()}
    >
      <PreviewProjectView name="recipes" />
    </ProjectFormView>
  ),
};
