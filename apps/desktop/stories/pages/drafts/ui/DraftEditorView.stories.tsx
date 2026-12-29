import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, userEvent } from "storybook/test";

import { AppliedView, AskAiBarView } from "../../../../src/renderer/pages/drafts/ui/AskAiBarView";
import {
  DraftEditorHeaderView,
  DraftEditorView,
  DraftHistoryView,
} from "../../../../src/renderer/pages/drafts/ui/DraftEditorView";

const launch = fn();
const remove = fn();

const meta = {
  title: "Drafts/Draft editor",
  component: DraftEditorView,
  decorators: [
    (Story) => (
      <div className="flex h-160">
        <Story />
      </div>
    ),
  ],
  args: {
    header: (
      <DraftEditorHeaderView
        projectName="Chef"
        title="Search in settings"
        save="saved"
        launchable
        onClose={fn()}
        onAsk={fn()}
        onLaunch={launch}
        onDelete={remove}
      />
    ),
    heading: "Search in settings",
    title: "Search in settings",
    titleLimit: 120,
    titlePlaceholder: "Untitled",
    history: <DraftHistoryView edited="2h ago" />,
    initialBody: "## Goal\n\nFind a setting by its name.\n\n- [ ] Show the page it is on",
    onAsk: fn(),
    onTitleChange: fn(),
    onTitleBlur: fn(),
    onBodyChange: fn(),
    onFocusBody: fn(),
  },
} satisfies Meta<typeof DraftEditorView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Written: Story = {
  play: async ({ args, canvas }) => {
    const title = canvas.getByRole("textbox", { name: "Title" });

    fireEvent.change(title, { target: { value: "Search the settings" } });
    await expect(args.onTitleChange).toHaveBeenCalledWith("Search the settings");
    await userEvent.click(title);
    await userEvent.keyboard("{Enter}");
    await expect(args.onFocusBody).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Control>}j{/Control}");
    await expect(args.onAsk).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Launch" }));
    await expect(launch).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Delete draft Search in settings" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};

export const Fresh: Story = {
  args: { heading: "Untitled", title: "", initialBody: "", focusTitle: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus();
  },
};

export const Launched: Story = {
  args: {
    history: (
      <DraftHistoryView
        edited="3d ago"
        launched="2d ago"
        missionId="settings-search"
        missionName="Search in settings"
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Open “Search in settings”" })).toHaveAttribute(
      "href",
      expect.stringContaining("/missions/settings-search"),
    );
  },
};

export const AiWorking: Story = {
  args: {
    header: (
      <DraftEditorHeaderView
        projectName="Chef"
        title="Search in settings"
        save="saving"
        working
        launchable={false}
        onClose={fn()}
        onAsk={fn()}
        onLaunch={fn()}
        onDelete={fn()}
      />
    ),
    titleAssist: "working",
    assist: "working",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveAttribute("readonly");
    await expect(canvas.getByRole("button", { name: "Ask AI" })).toBeDisabled();
  },
};

export const AiApplied: Story = {
  args: {
    titleAssist: "landed",
    assist: "landed",
    askBar: (
      <AskAiBarView working={false} onStop={fn()} onClose={fn()}>
        <AppliedView
          instruction="Cover the edge cases"
          target="the draft"
          onUndo={fn()}
          onClose={fn()}
        />
      </AskAiBarView>
    ),
  },
};

export const Launching: Story = {
  args: {
    header: (
      <DraftEditorHeaderView
        projectName="Chef"
        title="Search in settings"
        save="saved"
        launching
        launchable={false}
        onClose={fn()}
        onAsk={fn()}
        onLaunch={fn()}
        onDelete={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Launch/ })).toBeDisabled();
  },
};

export const NotSaved: Story = {
  args: {
    header: (
      <DraftEditorHeaderView
        projectName="Chef"
        title="Search in settings"
        save="error"
        launchable
        onClose={fn()}
        onAsk={fn()}
        onLaunch={fn()}
        onDelete={fn()}
      />
    ),
    error: "Couldn’t save. Chef is offline.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Couldn’t save. Chef is offline.");
  },
};
