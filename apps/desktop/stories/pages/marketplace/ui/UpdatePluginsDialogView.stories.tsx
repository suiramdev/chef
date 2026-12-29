import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  OverrideChange,
  PartChange,
  PluginUpdateChanges,
  UpdatePluginsDialogView,
} from "../../../../src/renderer/pages/marketplace/ui/UpdatePluginsDialogView";

const meta = {
  title: "Marketplace/Update plug-ins",
  component: UpdatePluginsDialogView,
  args: {
    label: "Compact header",
    loading: false,
    error: undefined,
    updatable: true,
    onClose: fn(),
    onUpdate: fn(),
    children: (
      <PluginUpdateChanges
        name="Compact header"
        versions="1.0.0 → 1.1.0"
        problem={null}
        parts={
          <PartChange>
            Adds a part that runs in Chef’s local service. It stays off until you turn it on.
          </PartChange>
        }
        overrides={
          <>
            <OverrideChange address="widgets/sidebar/ui/Sidebar" change="New" />
            <OverrideChange address="widgets/header/ui/Header" change="Removed" />
          </>
        }
      />
    ),
  },
} satisfies Meta<typeof UpdatePluginsDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Changes: Story = {
  play: async ({ args }) => {
    await expect(
      await screen.findByRole("list", { name: "Parts of Chef Compact header changes" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    await expect(args.onUpdate).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const SameParts: Story = {
  args: {
    children: (
      <PluginUpdateChanges
        name="Compact header"
        versions="1.0.0 → 1.0.1"
        problem={null}
        parts={false}
        overrides={false}
      />
    ),
  },
};

export const Broken: Story = {
  args: {
    updatable: false,
    children: (
      <PluginUpdateChanges
        name="Compact header"
        versions="1.0.0 → 2.0.0"
        problem="It needs a newer version of Chef."
        parts={false}
        overrides={false}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Update" })).toBeDisabled();
  },
};

export const Loading: Story = {
  args: { loading: true, updatable: false, children: undefined },
};

export const Failed: Story = {
  args: {
    error: "npm couldn’t be reached. Check your connection, then try again.",
    updatable: false,
    children: undefined,
  },
};
