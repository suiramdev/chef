import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { TabStrip } from "../../../src/renderer/shared/ui/tab-strip";

function Tab({ selected = false, children }: { selected?: boolean; children: string }) {
  return (
    <Button type="button" role="tab" variant="ghost" size="sm" aria-selected={selected}>
      {children}
    </Button>
  );
}

const meta = {
  title: "Shared/Tab strip",
  component: TabStrip,
  decorators: [
    (Story) => (
      <div className="w-72">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "Mission tabs",
    children: (
      <>
        <Tab selected>Conversation</Tab>
        <Tab>Changes</Tab>
      </>
    ),
  },
} satisfies Meta<typeof TabStrip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Fits: Story = {};

export const Overflows: Story = {
  args: {
    children: (
      <>
        <Tab selected>Conversation</Tab>
        <Tab>Changes</Tab>
        <Tab>Files</Tab>
        <Tab>Terminal</Tab>
        <Tab>Pull request</Tab>
      </>
    ),
  },
  play: async ({ canvas }) => {
    const strip = canvas.getByRole("tablist");
    const fade = (edge: "s" | "e") =>
      getComputedStyle(strip).getPropertyValue(`--scroll-fade-${edge}`);

    await waitFor(() => expect(fade("e")).toBe("32px"));
    await expect(fade("s")).toBe("0px");

    strip.scrollLeft = strip.scrollWidth;

    await waitFor(() => expect(fade("s")).toBe("32px"));
    await expect(fade("e")).toBe("0px");
  },
};
