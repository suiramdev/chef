import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AskAiSheet,
  DeleteDraftSheet,
  DraftNotFoundView,
  DraftView,
} from "../../../src/screens/drafts/draftId-view";

const ask = fn();
const remove = fn();

const meta = {
  title: "Screens/Draft",
  component: DraftView,
  args: {
    title: "Scale ingredients",
    body: "Let people pick **how many servings** they cook.\n\n- Round to whole eggs\n- Keep the units",
    untitled: "Untitled",
    mode: "write",
    saving: "saved",
    saved: "2m",
    editable: true,
    working: false,
    onTitle: fn(),
    onBody: fn(),
    onMode: fn(),
    onRetrySave: fn(),
    onAsk: fn(),
    onDelete: fn(),
    onStart: fn(),
    onOpenMission: fn(),
    onUndoAssist: fn(),
    onDismissAssist: fn(),
  },
} satisfies Meta<typeof DraftView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Writing: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Title" }), "!");
    await expect(args.onTitle).toHaveBeenCalledWith("Scale ingredients!");
    await userEvent.click(canvas.getByText("Read"));
    await expect(args.onMode).toHaveBeenCalledWith("read");
    await userEvent.click(canvas.getByRole("button", { name: "Start mission" }));
    await expect(args.onStart).toHaveBeenCalled();
  },
};

export const Reading: Story = { args: { mode: "read" } };

export const Empty: Story = {
  args: { title: "", body: "", mode: "read" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing written yet.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Start mission" })).toBeDisabled();
  },
};

export const CouldNotSave: Story = {
  args: { saving: "failed" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetrySave).toHaveBeenCalled();
  },
};

export const AlreadyStarted: Story = {
  args: { mission: "Scale ingredients", mode: "read" },
};

export const AiWorking: Story = {
  args: { assist: "working", assistDetail: "Cover the edge cases", working: true },
};

export const AiApplied: Story = {
  args: { assist: "applied", assistDetail: "Cover the edge cases", mode: "read" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.onUndoAssist).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Keep" }));
    await expect(args.onDismissAssist).toHaveBeenCalled();
  },
};

export const AiFailed: Story = {
  args: { assist: "failed", assistDetail: "The model account is signed out." },
};

export const ReadOnly: Story = { args: { editable: false, mode: "read" } };

export const NotFound: Story = { render: () => <DraftNotFoundView /> };

export const AskingAi: Story = {
  args: {
    sheets: (
      <AskAiSheet
        open
        instruction="Cover the edge cases"
        model="Claude Haiku 4.5, Low"
        onInstruction={fn()}
        onModel={fn()}
        onAsk={ask}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await screen.findByRole("textbox", { name: "What should change?" });
    await userEvent.click(screen.getAllByRole("button", { name: "Ask AI" }).at(-1)!);
    await expect(ask).toHaveBeenCalled();
  },
};

export const Deleting: Story = {
  args: { sheets: <DeleteDraftSheet open onClose={fn()} onDelete={remove} /> },
  play: async ({ userEvent }) => {
    await screen.findByText("Delete this draft?");
    await userEvent.click(screen.getAllByRole("button", { name: "Delete draft" }).at(-1)!);
    await expect(remove).toHaveBeenCalled();
  },
};
