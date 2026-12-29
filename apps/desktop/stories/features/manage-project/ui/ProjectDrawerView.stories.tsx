import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { RepositoryIconView } from "../../../../src/renderer/entities/repository";
import {
  ProjectDrawerView,
  ProjectFormView,
  ProjectImageFieldView,
  ProjectNameFieldView,
  ProjectRepositoriesView,
  SelectedRepositoryRowView,
} from "../../../../src/renderer/features/manage-project/ui/ProjectDrawerView";

const removeRecipes = fn();

const meta = {
  title: "Projects/Project drawer",
  component: ProjectDrawerView,
  decorators: [
    (Story) => (
      <div onSubmit={(event) => event.preventDefault()}>
        <Story />
      </div>
    ),
  ],
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <ProjectFormView
        title="Add project"
        description="Group the repositories behind one product."
        busy={false}
        submitLabel="Create project"
        submitDisabled={false}
        progress="Saving…"
        onSubmit={fn()}
      >
        <ProjectNameFieldView
          value=""
          folder="~/.chef/projects/project"
          invalid={false}
          onValueChange={fn()}
        />
        <ProjectImageFieldView
          image={null}
          icon={<RepositoryIconView />}
          invalid={false}
          onChoose={fn()}
          onRemove={fn()}
        />
        <ProjectRepositoriesView
          title="Repositories"
          selected={0}
          hint="Pick repositories below, or create an empty project and add them later."
          picker={null}
        />
      </ProjectFormView>
    ),
  },
} satisfies Meta<typeof ProjectDrawerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Create: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByRole("dialog", { name: "Add project" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const Edit: Story = {
  args: {
    children: (
      <ProjectFormView
        title="Edit project"
        description="Rename it, change its image or add repositories."
        busy={false}
        submitLabel="Add 2 repositories"
        submitDisabled={false}
        progress="Saving…"
        onSubmit={fn()}
      >
        <ProjectNameFieldView
          value="Kitchen"
          folder="~/.chef/projects/kitchen"
          invalid={false}
          onValueChange={fn()}
        />
        <ProjectImageFieldView
          image="/assets/chef.png"
          icon={<RepositoryIconView />}
          invalid={false}
          onChoose={fn()}
          onRemove={fn()}
        />
        <ProjectRepositoriesView
          title="Add repositories"
          selected={2}
          hint="1 repository already in this project. Pick more below."
          picker={null}
        >
          <SelectedRepositoryRowView
            icon={<RepositoryIconView provider="github" />}
            label="kitchen-dev/api"
            location="~/.chef/projects/kitchen/api"
            failed={false}
            onRemove={fn()}
          />
          <SelectedRepositoryRowView
            icon={<RepositoryIconView />}
            label="recipes"
            location="/Users/sam/code/recipes"
            failed={false}
            onRemove={removeRecipes}
          />
        </ProjectRepositoriesView>
      </ProjectFormView>
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove recipes" }));
    await expect(removeRecipes).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: {
    children: (
      <ProjectFormView
        title="Add project"
        description="Group the repositories behind one product."
        busy={false}
        error="Git couldn’t clone kitchen-dev/api. Check that you can read it."
        submitLabel="Create project"
        submitDisabled={false}
        progress="Saving…"
        onSubmit={fn()}
      >
        <ProjectRepositoriesView title="Repositories" selected={1} hint="" picker={null}>
          <SelectedRepositoryRowView
            icon={<RepositoryIconView provider="github" />}
            label="kitchen-dev/api"
            location="~/.chef/projects/kitchen/api"
            failed
            onRemove={fn()}
          />
        </ProjectRepositoriesView>
      </ProjectFormView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toBeInTheDocument();
    await expect(screen.getByRole("listitem")).toHaveAttribute("aria-invalid", "true");
  },
};

export const Cloning: Story = {
  args: {
    children: (
      <ProjectFormView
        title="Add project"
        description="Group the repositories behind one product."
        busy
        submitLabel="Create project"
        submitDisabled
        progress="Cloning 2 repositories…"
        onSubmit={fn()}
      >
        <ProjectNameFieldView
          value="Kitchen"
          folder="~/.chef/projects/kitchen"
          invalid={false}
          onValueChange={fn()}
        />
      </ProjectFormView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Project name" })).toBeDisabled();
  },
};
