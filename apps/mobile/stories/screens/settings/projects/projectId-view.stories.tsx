import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  ArchiveProjectSheet,
  DeleteProjectSheet,
  ProjectTextSheet,
  ProjectView,
  RepositoryRowView,
  RepositorySheet,
} from "../../../../src/screens/settings/projects/projectId-view";

const openRepository = fn();
const chooseFolder = fn();
const save = fn();
const archive = fn();
const remove = fn();

const meta = {
  title: "Screens/Settings/Project",
  component: ProjectView,
  args: {
    name: "Recipes",
    server: "Studio",
    missions: 12,
    repositories: 2,
    archived: false,
    editable: true,
    onRestore: fn(),
    onName: fn(),
    onAddRepository: fn(),
    onArchive: fn(),
    onDelete: fn(),
    children: [
      <RepositoryRowView
        key="recipes"
        name="recipes"
        folder="/Users/marius/code/recipes"
        branch="main"
        onPress={openRepository}
      />,
      <RepositoryRowView
        key="api"
        name="recipes-api"
        folder="/Users/marius/code/recipes-api"
        branch={null}
        onPress={fn()}
      />,
    ],
  },
} satisfies Meta<typeof ProjectView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editable: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /code\/recipes ?main/ }));
    await expect(openRepository).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Delete project" }));
    await expect(args.onDelete).toHaveBeenCalled();
  },
};

export const Archived: Story = {
  args: { archived: true },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.queryByRole("button", { name: "Archive project" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(args.onRestore).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: {
    editable: false,
    repositories: 1,
    children: (
      <RepositoryRowView name="recipes" folder="/Users/marius/code/recipes" branch="main" />
    ),
  },
};

export const RepositoryOptions: Story = {
  args: {
    sheets: (
      <RepositorySheet
        open
        name="recipes"
        branch={null}
        folder="/Users/marius/code/recipes"
        remote="git@github.com:chef/recipes.git"
        onBranch={fn()}
        onFolder={chooseFolder}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Folder/ }));
    await expect(chooseFolder).toHaveBeenCalled();
  },
};

export const Renaming: Story = {
  args: {
    sheets: (
      <ProjectTextSheet
        open
        asks="name"
        server="Studio"
        text="Recipes"
        onText={fn()}
        onSave={save}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalled();
  },
};

export const MovingRepository: Story = {
  args: {
    sheets: (
      <ProjectTextSheet
        open
        asks="path"
        server="Studio"
        text="/Users/marius/code/recipes"
        onText={fn()}
        onSave={fn()}
        onClose={fn()}
      />
    ),
  },
};

export const Archiving: Story = {
  args: {
    sheets: <ArchiveProjectSheet open name="Recipes" onArchive={archive} onClose={fn()} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await expect(archive).toHaveBeenCalled();
  },
};

export const Deleting: Story = {
  args: {
    sheets: (
      <DeleteProjectSheet
        open
        name="Recipes"
        typed="Recipes"
        missions={12}
        worktrees={3}
        running={false}
        onTyped={fn()}
        onDelete={remove}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await screen.findByText("Delete Recipes?");
    await userEvent.click(screen.getAllByRole("button", { name: "Delete project" }).at(-1)!);
    await expect(remove).toHaveBeenCalled();
  },
};

export const StillRunning: Story = {
  args: {
    sheets: (
      <DeleteProjectSheet
        open
        name="Recipes"
        typed=""
        missions={0}
        worktrees={0}
        running
        onTyped={fn()}
        onDelete={fn()}
        onClose={fn()}
      />
    ),
  },
};
