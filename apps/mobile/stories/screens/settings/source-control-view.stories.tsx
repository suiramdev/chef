import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ForgeView, SourceControlView } from "../../../src/screens/settings/source-control-view";
import { SwitchRow } from "../../../src/settings/parts";

const refresh = fn();
const toggle = fn();

const meta = {
  title: "Screens/Settings/Source control",
  component: SourceControlView,
  args: {
    git: "2.51.0",
    children: [
      <ForgeView
        key="github"
        label="GitHub"
        cli="gh"
        command="gh auth login"
        server="Studio"
        state="signed-in"
        onRefresh={refresh}
      >
        <SwitchRow title="github.com" detail="Signed in as marius" value onChange={toggle} />
        <SwitchRow title="git.example.com" detail="Signed in" value={false} onChange={fn()} />
      </ForgeView>,
      <ForgeView
        key="gitlab"
        label="GitLab"
        cli="glab"
        command="glab auth login"
        server="Studio"
        state="signed-out"
        onRefresh={fn()}
      />,
      <ForgeView
        key="gitea"
        label="Gitea / Codeberg"
        cli="tea"
        command="tea login add"
        server="Studio"
        state="missing"
        onRefresh={fn()}
      />,
    ],
  },
} satisfies Meta<typeof SourceControlView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SignedIn: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "github.com" }));
    await expect(toggle).toHaveBeenCalledWith(false);
    await userEvent.click(canvas.getAllByRole("button", { name: "Refresh" })[0]!);
    await expect(refresh).toHaveBeenCalled();
  },
};

export const Checking: Story = {
  args: {
    git: "Checking…",
    children: (
      <ForgeView
        label="GitHub"
        cli="gh"
        command="gh auth login"
        server="Studio"
        state="checking"
        refreshing
        onRefresh={fn()}
      />
    ),
  },
};

export const CheckFailed: Story = {
  args: {
    git: "Not installed",
    children: (
      <ForgeView
        label="GitHub"
        cli="gh"
        command="gh auth login"
        server="Studio"
        state="checking"
        problem="The server took too long to answer."
        onRefresh={fn()}
      />
    ),
  },
};
