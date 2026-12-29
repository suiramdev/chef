import type { Meta, StoryObj } from "@storybook/react-vite";

import dusk from "../src/assets/dusk.png";
import { ComposerRecordingView } from "../src/components/ComposerRecordingView";

const meta = {
  title: "Composer recording",
  component: ComposerRecordingView,
  args: { recording: dusk, still: dusk, phone: dusk, phoneStill: dusk },
} satisfies Meta<typeof ComposerRecordingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
