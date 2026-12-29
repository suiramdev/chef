import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CodeViewerView,
  EditBarView,
} from "../../../../src/renderer/pages/mission/ui/CodeViewerView";

const onSave = fn();
const onDiscard = fn();

const meta = {
  title: "Mission/Code viewer",
  component: CodeViewerView,
  decorators: [
    (Story) => (
      <div className="flex h-64 w-2xl flex-col border">
        <Story />
      </div>
    ),
  ],
  args: {},
} satisfies Meta<typeof CodeViewerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Unsaved: Story = {
  args: {
    children: (
      <EditBarView
        saving={false}
        conflict={null}
        readOnly={false}
        onSave={onSave}
        onDiscard={onDiscard}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Unsaved changes");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(onSave).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Discard changes" }));
    await expect(onDiscard).toHaveBeenCalledOnce();
  },
};

export const NoEdits: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const Saving: Story = {
  args: {
    children: (
      <EditBarView saving conflict={null} readOnly={false} onSave={onSave} onDiscard={onDiscard} />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Saving…" })).toBeDisabled();
  },
};

export const ChangedOnDisk: Story = {
  args: {
    children: (
      <EditBarView
        saving={false}
        conflict="changed"
        readOnly={false}
        onSave={onSave}
        onDiscard={onDiscard}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Overwrite" })).toBeEnabled();
  },
};

export const DeletedOnDisk: Story = {
  args: {
    children: (
      <EditBarView
        saving={false}
        conflict="deleted"
        readOnly={false}
        onSave={onSave}
        onDiscard={onDiscard}
      />
    ),
  },
};

export const SaveFailed: Story = {
  args: {
    children: (
      <EditBarView
        saving={false}
        conflict={null}
        error="Chef can't write to this folder."
        readOnly={false}
        onSave={onSave}
        onDiscard={onDiscard}
      />
    ),
  },
};

export const ReadOnly: Story = {
  args: {
    children: (
      <EditBarView saving={false} conflict={null} readOnly onSave={onSave} onDiscard={onDiscard} />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Save" })).toBeNull();
  },
};
