import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chef/ui/components/resizable";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

type ResizableStoryArgs = ComponentProps<typeof ResizablePanelGroup> &
  Pick<ComponentProps<typeof ResizableHandle>, "withHandle">;

function Workspace({ orientation, withHandle, ...args }: ResizableStoryArgs) {
  const vertical = orientation === "vertical";

  return (
    <div className="h-72 w-lg rounded-control border">
      <ResizablePanelGroup {...args} orientation={orientation}>
        <ResizablePanel defaultSize="35" minSize="20">
          <section aria-label={vertical ? "Editor" : "Files"} className="h-full p-4 text-body">
            <h4 className="weight-semibold">{vertical ? "Editor" : "Files"}</h4>
            <p className="text-muted-foreground">
              {vertical ? "Draft your message here." : "Readme, Changelog, License"}
            </p>
          </section>
        </ResizablePanel>
        <ResizableHandle
          withHandle={withHandle}
          aria-label={vertical ? "Resize editor" : "Resize files"}
        />
        <ResizablePanel defaultSize="65" minSize="20">
          <section aria-label={vertical ? "Preview" : "Document"} className="h-full p-4 text-body">
            <h4 className="weight-semibold">{vertical ? "Preview" : "Document"}</h4>
            <p className="text-muted-foreground">
              {vertical
                ? "The rendered message appears below the editor."
                : "Select a file to read its contents."}
            </p>
          </section>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

const meta = {
  title: "Primitives/Resizable",
  component: ResizablePanelGroup,
  render: (args) => <Workspace {...args} />,
  args: { orientation: "horizontal", withHandle: true, disabled: false },
  argTypes: {
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
    withHandle: { control: "boolean" },
    disabled: { control: "boolean" },
  },
} satisfies Meta<ResizableStoryArgs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  play: async ({ canvas }) => {
    const handle = canvas.getByRole("separator", { name: "Resize files" });
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "35"));
    handle.focus();
    await expect(handle).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "40"));
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "30"));
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "20"));
  },
};

export const Vertical: Story = {
  args: { orientation: "vertical" },
  play: async ({ canvas }) => {
    const handle = canvas.getByRole("separator", { name: "Resize editor" });
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "35"));
    handle.focus();
    await expect(handle).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(handle).toHaveAttribute("aria-valuenow", "35");
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "40"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "30"));
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const handle = canvas.getByRole("separator", { name: "Resize files" });
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "35"));
    handle.focus();
    await expect(handle).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(handle).toHaveAttribute("aria-valuenow", "35");
  },
};
