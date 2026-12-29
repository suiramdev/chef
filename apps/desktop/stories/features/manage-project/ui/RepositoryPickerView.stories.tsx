import { ToggleGroupItem } from "@chef/ui/components/toggle-group";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { RepositoryIconView } from "../../../../src/renderer/entities/repository";
import {
  RepositoryPickerView,
  ForgeNoticeView,
  ForgeRepositoriesView,
  HostErrorView,
  HostRepositoriesView,
  LoadingRepositoriesView,
  LocalRepositoryView,
  MissingCliView,
  RepositoryListView,
  RepositoryRowView,
  SignInCommandView,
  UrlRepositoryView,
} from "../../../../src/renderer/features/manage-project/ui/RepositoryPickerView";

const addUrl = fn();
const pick = fn();
const loadMore = fn();
const changeHost = fn();

const meta = {
  title: "Projects/Repository picker",
  component: RepositoryPickerView,
  decorators: [
    (Story) => (
      <div className="w-lg">
        <Story />
      </div>
    ),
  ],
  args: {
    source: "url",
    onSourceChange: fn(),
    sources: (
      <>
        <ToggleGroupItem value="github">GitHub</ToggleGroupItem>
        <ToggleGroupItem value="gitlab">GitLab</ToggleGroupItem>
        <ToggleGroupItem value="local">Local</ToggleGroupItem>
        <ToggleGroupItem value="url">URL</ToggleGroupItem>
      </>
    ),
    children: (
      <UrlRepositoryView
        url="git@github.com:kitchen-dev/api.git"
        invalid={false}
        onUrlChange={fn()}
        onAdd={addUrl}
      />
    ),
  },
} satisfies Meta<typeof RepositoryPickerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Url: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Local" }));
    await expect(args.onSourceChange).toHaveBeenCalledWith("local");
    await userEvent.type(canvas.getByRole("textbox", { name: "Git URL" }), "{Enter}");
    await expect(addUrl).toHaveBeenCalledOnce();
  },
};

export const UrlRefused: Story = {
  args: {
    error: "This repository is already in the project.",
    children: (
      <UrlRepositoryView
        url="git@github.com:kitchen-dev/api.git"
        invalid
        onUrlChange={fn()}
        onAdd={fn()}
      />
    ),
  },
};

export const UrlOnServer: Story = {
  args: {
    children: (
      <UrlRepositoryView
        url=""
        invalid={false}
        serverName="Studio"
        onUrlChange={fn()}
        onAdd={fn()}
      />
    ),
  },
};

export const Local: Story = {
  args: {
    source: "local",
    children: (
      <LocalRepositoryView
        path="/Users/sam/code/recipes"
        onPathChange={fn()}
        onBrowse={fn()}
        onAdd={fn()}
      />
    ),
  },
};

export const MissingCli: Story = {
  args: {
    source: "github",
    children: (
      <MissingCliView
        cli="gh"
        signIn={<SignInCommandView>gh auth login</SignInCommandView>}
        onUseUrl={fn()}
      />
    ),
  },
};

export const SignedOut: Story = {
  args: {
    source: "github",
    children: (
      <ForgeNoticeView onRetry={fn()} onUseUrl={fn()}>
        Sign in with <SignInCommandView>gh auth login</SignInCommandView> to browse your GitHub
        repositories, then try again.
      </ForgeNoticeView>
    ),
  },
};

export const HostsTurnedOff: Story = {
  args: {
    source: "github",
    children: (
      <ForgeNoticeView onUseUrl={fn()}>
        Every GitHub host is turned off in Settings › Source Control.
      </ForgeNoticeView>
    ),
  },
};

export const CheckingSignIns: Story = {
  args: {
    source: "github",
    children: (
      <ForgeRepositoriesView
        forge="GitHub"
        filter=""
        onFilterChange={fn()}
        hostnames={[]}
        host={undefined}
        onHostChange={fn()}
      >
        <LoadingRepositoriesView label="Checking your gh sign-ins…" />
      </ForgeRepositoriesView>
    ),
  },
};

export const Repositories: Story = {
  args: {
    source: "github",
    children: (
      <ForgeRepositoriesView
        forge="GitHub"
        filter=""
        onFilterChange={fn()}
        hostnames={["github.com"]}
        host={undefined}
        onHostChange={fn()}
      >
        <HostRepositoriesView hostname="github.com" grouped={false} account="sam">
          <RepositoryListView
            label="GitHub repositories on github.com"
            hasMore
            loadingMore={false}
            onLoadMore={loadMore}
          >
            <RepositoryRowView
              icon={<RepositoryIconView provider="github" />}
              owner="kitchen-dev"
              name="api"
              state="in-project"
              onToggle={fn()}
            />
            <RepositoryRowView
              icon={<RepositoryIconView provider="github" />}
              owner="kitchen-dev"
              name="web"
              state="picked"
              onToggle={fn()}
            />
            <RepositoryRowView
              icon={<RepositoryIconView provider="github" />}
              owner="sam"
              name="recipes"
              state="available"
              onToggle={pick}
            />
          </RepositoryListView>
        </HostRepositoriesView>
      </ForgeRepositoriesView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /kitchen-dev\/api/ })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: /kitchen-dev\/web/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(canvas.getByRole("button", { name: "sam/recipes" }));
    await expect(pick).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Load more repositories" }));
    await expect(loadMore).toHaveBeenCalledOnce();
  },
};

export const SeveralHosts: Story = {
  args: {
    source: "gitlab",
    children: (
      <ForgeRepositoriesView
        forge="GitLab"
        filter="menu"
        onFilterChange={fn()}
        hostnames={["gitlab.com", "git.kitchen.dev", "git.old-kitchen.dev"]}
        host={undefined}
        onHostChange={changeHost}
      >
        <HostRepositoriesView hostname="gitlab.com" grouped account="sam">
          <RepositoryListView
            label="GitLab repositories on gitlab.com"
            empty="No loaded repository matches “menu”."
            hasMore
            loadingMore
            moreError="Couldn’t load more repositories."
            onLoadMore={fn()}
          />
        </HostRepositoriesView>
        <HostRepositoriesView hostname="git.kitchen.dev" grouped>
          <LoadingRepositoriesView label="Loading repositories from git.kitchen.dev…" rows={3} />
        </HostRepositoriesView>
        <HostRepositoriesView hostname="git.old-kitchen.dev" grouped>
          <HostErrorView
            message="git.old-kitchen.dev didn’t answer."
            onRetry={fn()}
            onUseUrl={fn()}
          />
        </HostRepositoriesView>
      </ForgeRepositoriesView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "git.kitchen.dev" }));
    await expect(changeHost).toHaveBeenCalledWith("git.kitchen.dev");
  },
};
