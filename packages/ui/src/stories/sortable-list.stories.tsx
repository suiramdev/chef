import { SortableList } from "@chef/ui/components/sortable-list";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function SortableListDemo({ items }: { items: ReadonlyArray<string> }) {
  const [order, setOrder] = useState(items);

  return (
    <SortableList
      aria-label="Accounts"
      ids={order}
      itemLabel={(id) => id}
      onReorder={async (next) => setOrder(next)}
      className="w-80"
    >
      {(id, handle, index) => (
        <div className="flex items-center gap-2 p-3 text-body">
          {handle}
          <span className="text-muted-foreground tabular-nums">{index + 1}</span>
          {id}
        </div>
      )}
    </SortableList>
  );
}

const meta = {
  title: "Primitives/Sortable List",
  component: SortableListDemo,
  args: { items: ["Personal", "Work", "Company key"] },
} satisfies Meta<typeof SortableListDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overview: Story = {};

export const KeyboardReorder: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const names = () => canvas.getAllByRole("listitem").map((item) => item.ariaLabel);
    const handle = canvas.getByRole("button", { name: "Move Work" });

    handle.focus();
    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() => expect(names()).toEqual(["Work", "Personal", "Company key"]));
    await waitFor(() => expect(canvas.getByRole("button", { name: "Move Work" })).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Work moved to position 1 of 3.");

    await userEvent.keyboard("{ArrowUp}");
    await expect(names()).toEqual(["Work", "Personal", "Company key"]);
  },
};

export const SingleItem: Story = {
  args: { items: ["Personal"] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button")).not.toBeInTheDocument();
  },
};
