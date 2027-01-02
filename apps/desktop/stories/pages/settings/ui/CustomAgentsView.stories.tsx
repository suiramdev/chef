import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CustomAgentRow,
  CustomAgentsView,
} from "../../../../src/renderer/pages/settings/ui/CustomAgentsView";

const add = fn();
const edit = fn();
const remove = fn();

const meta = {
  title: "Settings/Custom agents",
  component: CustomAgentsView,
  args: { onAdd: add },
} satisfies Meta<typeof CustomAgentsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add agent" }));
    await expect(add).toHaveBeenCalled();
  },
};

export const Agents: Story = {
  args: {
    children: (
      <>
        <CustomAgentRow
          name="Sous-chef"
          commandLine="sous-chef acp"
          state="ready"
          onEdit={edit}
          onRemove={remove}
        />
        <CustomAgentRow
          name="Baker"
          commandLine="baker --acp"
          state="starting"
          onEdit={edit}
          onRemove={remove}
        />
        <CustomAgentRow
          name="Butcher"
          commandLine="/opt/kitchen/butcher acp"
          state="missing"
          onEdit={edit}
          onRemove={remove}
        />
        <CustomAgentRow
          name="Waiter"
          commandLine="waiter serve"
          state="failed"
          onEdit={edit}
          onRemove={remove}
        />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit Baker" }));
    await expect(edit).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Remove Waiter" }));
    await expect(remove).toHaveBeenCalled();
  },
};
