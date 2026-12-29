import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  FileScreenView,
  FileStatusView,
  ImageFileView,
  TextFileView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/file-view";

const pixel =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Crect width='80' height='80' fill='teal'/%3E%3C/svg%3E";

const text = "export const limit = 4;\n\nexport const name = 'pool';";
const write = fn();

const meta = {
  title: "Screens/Mission/File",
  component: FileScreenView,
  args: {
    path: "src/workers/pool.ts",
    size: "52 B",
    scroll: true,
    onCopy: fn(),
    onDiscard: fn(),
    onSave: fn(),
    children: <TextFileView path="src/workers/pool.ts" text={text} editable onText={write} />,
  },
} satisfies Meta<typeof FileScreenView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Text: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Copy file" }));
    await expect(args.onCopy).toHaveBeenCalled();
    await userEvent.type(canvas.getByLabelText("Contents of src/workers/pool.ts"), "!");
    await expect(write).toHaveBeenCalled();
  },
};

export const Unsaved: Story = {
  args: { changed: true },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Discard" }));
    await expect(args.onDiscard).toHaveBeenCalled();
  },
};

export const Conflict: Story = { args: { changed: true, conflict: true } };

export const Picture: Story = {
  args: {
    path: "assets/logo.svg",
    scroll: false,
    onCopy: undefined,
    children: <ImageFileView path="assets/logo.svg" source={pixel} />,
  },
};

export const TooLarge: Story = {
  args: {
    path: "bun.lock",
    size: "14 MB",
    scroll: false,
    onCopy: undefined,
    children: <FileStatusView state="too-large" onRetry={fn()} />,
  },
};

export const NoPreview: Story = {
  args: {
    path: "assets/font.woff2",
    scroll: false,
    onCopy: undefined,
    children: <FileStatusView state="binary" onRetry={fn()} />,
  },
};

export const Loading: Story = {
  args: {
    size: null,
    scroll: false,
    onCopy: undefined,
    children: <FileStatusView state="loading" onRetry={fn()} />,
  },
};

export const Failed: Story = {
  args: {
    size: null,
    scroll: false,
    onCopy: undefined,
    children: <FileStatusView state="failed" error="Studio didn’t answer." onRetry={fn()} />,
  },
};
