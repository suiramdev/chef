import { Button } from "@chef/ui/components/button";
import { SortableList } from "@chef/ui/components/sortable-list";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ModelOrderView,
  ModelRowView,
} from "../../../../src/renderer/pages/settings/ui/ModelOrderView";

const changeEffort = fn();
const useFirst = fn();

const addFallback = (
  <Button type="button" variant="outline">
    Add fallback model
  </Button>
);

const meta = {
  title: "Settings/Model order",
  component: ModelOrderView,
  args: {
    empty: false,
    selector: addFallback,
    children: (
      <SortableList
        aria-label="Model order"
        ids={["Claude Opus", "Claude Sonnet"]}
        itemLabel={(name) => name}
        onReorder={async () => {}}
      >
        {(name, handle, index) => (
          <ModelRowView
            handle={handle}
            position={index + 1}
            name={name}
            providerId="anthropic"
            providerName="Anthropic"
            levels={["low", "medium", "high"]}
            effort={null}
            auto={index === 0}
            first={index === 0}
            autoAvailable
            inUse={index === 0}
            dimmed={index > 0}
            description={index === 0 ? "Personal" : "Not used while switching models is off"}
            onEffort={changeEffort}
            onUseFirst={useFirst}
            onRemove={fn()}
          />
        )}
      </SortableList>
    ),
  },
} satisfies Meta<typeof ModelOrderView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoModels: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Effort for Claude Sonnet" }));
    await userEvent.click(await screen.findByRole("option", { name: "High" }));
    await expect(changeEffort).toHaveBeenCalledWith("high", false);
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Claude Sonnet" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Use first" }));
    await expect(useFirst).toHaveBeenCalledOnce();
  },
};

export const WithoutEffort: Story = {
  args: {
    children: (
      <ModelRowView
        handle={null}
        position={1}
        name="Claude Haiku"
        providerId="anthropic"
        providerName="Anthropic"
        levels={[]}
        effort={null}
        auto={false}
        first
        autoAvailable={false}
        inUse
        dimmed={false}
        description="Personal"
        onEffort={fn()}
        onUseFirst={fn()}
        onRemove={fn()}
      />
    ),
  },
};

export const EverythingUsedUp: Story = {
  args: { resumesAt: "16:30", resumingAccount: "Personal" },
};

export const Empty: Story = {
  args: {
    empty: true,
    selector: (
      <Button type="button" variant="outline">
        Choose a first model
      </Button>
    ),
    children: undefined,
  },
};
