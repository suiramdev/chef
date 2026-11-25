import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { MessageMention } from "@chef/ui/components/message-mention";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";

const avatar = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="6" fill="#6366f1"/><circle cx="7" cy="9" r="1.6" fill="#fff"/><circle cx="13" cy="9" r="1.6" fill="#fff"/></svg>',
)}`;

const meta = {
  title: "Primitives/Message Mention",
  component: MessageMention,
  args: { children: "recipe.ts" },
  render: () => (
    <TooltipProvider>
      <p className="w-full max-w-md rounded-2xl bg-muted px-3.5 py-2 text-sm leading-6">
        Ask{" "}
        <MessageMention
          avatar={<img src={avatar} alt="" />}
          title="Baker"
          description="Pastry chef"
        >
          Baker
        </MessageMention>{" "}
        to check{" "}
        <MessageMention
          data-kind="file"
          icon={<IconFileText />}
          title="kitchen"
          description="src/recipe.ts"
        >
          recipe.ts
        </MessageMention>{" "}
        in{" "}
        <MessageMention data-kind="repository" icon={<IconFolder1 />}>
          kitchen
        </MessageMention>{" "}
        using{" "}
        <MessageMention data-kind="skill" icon={<IconSparklesTwo />} title="better-ui">
          better-ui <span className="font-normal">skill</span>
        </MessageMention>
        .
      </p>
    </TooltipProvider>
  ),
} satisfies Meta<typeof MessageMention>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InlineReferences: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const agent = canvas.getByText("Baker").closest('[data-slot="message-mention"]')!;
    const repository = canvas.getByText("kitchen").closest('[data-slot="message-mention"]')!;

    await expect(agent.querySelector('[data-slot="message-mention-avatar"]')).not.toBeNull();
    await expect(agent).toHaveTextContent("Baker, Pastry chef");
    await expect(repository).not.toHaveAttribute("tabindex");

    await userEvent.tab();
    await expect(agent).toHaveFocus();
    await waitFor(() => expect(page.getByText("Pastry chef", { exact: true })).toBeVisible());

    await userEvent.tab();
    await waitFor(() => expect(page.getByText("src/recipe.ts", { exact: true })).toBeVisible());

    await userEvent.tab();
    await expect(
      canvas.getByText("better-ui").closest('[data-slot="message-mention"]'),
    ).toHaveFocus();
  },
};

export const LongLabel: Story = {
  render: () => (
    <p className="w-60 rounded-2xl bg-muted px-3.5 py-2 text-sm leading-6">
      See{" "}
      <MessageMention data-kind="file" icon={<IconFileText />}>
        an-extremely-long-file-name-that-never-breaks-on-its-own.config.ts
      </MessageMention>{" "}
      first.
    </p>
  ),
};
