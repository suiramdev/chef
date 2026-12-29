import { IconCheck } from "@pixilui/icons/react/check";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../../src/renderer/shared/plugins/MissionBadgesView";

const check = <IconCheck aria-hidden="true" className="size-3.5 shrink-0" />;
const puzzle = <IconPuzzle aria-hidden="true" className="size-3.5 shrink-0" />;

const meta = {
  title: "Plug-ins/Mission badges",
  component: MissionBadgesView,
  subcomponents: { MissionBadgeView },
} satisfies Meta<typeof MissionBadgesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Labels: Story = {
  args: {
    children: (
      <>
        <MissionBadgeView title="Ticket" label="CHEF-12" icon={puzzle} />
        <MissionBadgeView title="Checks" label="Passed" icon={check} tone="success" />
        <MissionBadgeView title="Review" label="Waiting" icon={puzzle} tone="warning" />
        <MissionBadgeView title="Deploy" label="Failed" icon={puzzle} tone="danger" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Checks: Passed")).toBeVisible();
  },
};

export const Icons: Story = {
  args: {
    icons: true,
    children: (
      <>
        <MissionBadgeView title="Checks" label="Passed" icon={check} tone="success" icons />
        <MissionBadgeView title="Deploy" label="Failed" icon={puzzle} tone="danger" icons />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTitle("Deploy: Failed")).toBeVisible();
  },
};
