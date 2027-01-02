import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor } from "storybook/test";

function DraftsFolder({ defaultOpen = false }: { defaultOpen?: boolean }) {
  return (
    <div className="w-72 rounded-control border p-2">
      <Collapsible defaultOpen={defaultOpen}>
        <CollapsibleTrigger
          render={<Button variant="ghost" className="group w-full justify-start" />}
        >
          <IconKnowledge aria-hidden="true" />
          <span>Drafts</span>
          <IconForward
            aria-hidden="true"
            className="ml-auto transition-transform duration-150 group-data-panel-open:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul
            aria-label="Folder documents"
            className="mt-1 flex flex-col gap-1 pl-9 text-body text-muted-foreground"
          >
            <li>Launch plan</li>
            <li>Meeting notes</li>
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

const meta = {
  title: "Primitives/Collapsible",
  component: Collapsible,
  args: { defaultOpen: false },
  render: ({ defaultOpen }) => <DraftsFolder defaultOpen={defaultOpen} />,
} satisfies Meta<typeof Collapsible>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Folder: Story = {
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("button", { name: "Drafts" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("list", { name: "Folder documents" })).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("list", { name: "Folder documents" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(canvas.queryByRole("list", { name: "Folder documents" })).not.toBeInTheDocument(),
    );

    await expect(trigger).toHaveFocus();
  },
};

export const Open: Story = { args: { defaultOpen: true } };
