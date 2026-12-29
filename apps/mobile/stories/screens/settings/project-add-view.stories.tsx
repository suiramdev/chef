import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  AddProjectView,
  ForgeSignedOutView,
  ListedRepositoryView,
  PickedRepositoryView,
  RepositoryListView,
} from "../../../src/screens/settings/project-add-view";
import { Chip } from "../../../src/ui/controls";

const pick = fn();
const unpick = fn();
const more = fn();
const openSourceControl = fn();

const meta = {
  title: "Screens/Settings/New project",
  component: AddProjectView,
  args: {
    named: true,
    name: "",
    suggestedName: "recipes",
    pickedCount: 1,
    picked: (
      <PickedRepositoryView
        name="recipes"
        place="https://github.com/chef/recipes.git"
        onRemove={unpick}
      />
    ),
    tab: "github",
    text: "",
    server: "Studio",
    folder: "~/chef",
    onName: fn(),
    onTab: fn(),
    onText: fn(),
    onAdd: fn(),
    children: (
      <RepositoryListView query="" empty={false} onQuery={fn()} onRetry={fn()} onMore={more}>
        {[
          <ListedRepositoryView key="recipes" name="recipes" owner="chef" picked onPress={fn()} />,
          <ListedRepositoryView
            key="api"
            name="recipes-api"
            owner="chef"
            picked={false}
            onPress={pick}
          />,
        ]}
      </RepositoryListView>
    ),
  },
} satisfies Meta<typeof AddProjectView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FromGitHub: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /recipes-api/ }));
    await expect(pick).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Remove recipes" }));
    await expect(unpick).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Load more" }));
    await expect(more).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Folder" }));
    await expect(args.onTab).toHaveBeenCalledWith("folder");
  },
};

export const GitUrl: Story = {
  args: { tab: "url", text: "https://github.com/chef/recipes.git", pickedCount: 0 },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add" }));
    await expect(args.onAdd).toHaveBeenCalled();
  },
};

export const Folder: Story = {
  args: { tab: "folder", named: false, pickedCount: 0 },
};

export const SignedOut: Story = {
  args: {
    tab: "gitlab",
    pickedCount: 0,
    children: <ForgeSignedOutView installed onSourceControl={openSourceControl} />,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Source control" }));
    await expect(openSourceControl).toHaveBeenCalled();
  },
};

export const ToolMissing: Story = {
  args: {
    tab: "forgejo",
    pickedCount: 0,
    children: <ForgeSignedOutView installed={false} onSourceControl={fn()} />,
  },
};

export const SeveralHosts: Story = {
  args: {
    pickedCount: 0,
    children: (
      <RepositoryListView
        hosts={
          <>
            <Chip label="github.com" active onPress={fn()} />
            <Chip label="git.example.com" onPress={fn()} />
          </>
        }
        query=""
        loading
        empty
        onQuery={fn()}
        onRetry={fn()}
      />
    ),
  },
};

export const NothingMatches: Story = {
  args: {
    pickedCount: 0,
    children: <RepositoryListView query="soup" empty onQuery={fn()} onRetry={fn()} />,
  },
};

export const CouldNotLoad: Story = {
  args: {
    pickedCount: 0,
    children: (
      <RepositoryListView
        query=""
        problem="GitHub didn’t answer in time."
        empty
        onQuery={fn()}
        onRetry={fn()}
      />
    ),
  },
};
