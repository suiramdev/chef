import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import bugFixerSmall from "../src/assets/agents/bug-fixer-small.webp";
import bugFixer from "../src/assets/agents/bug-fixer.webp";
import ceoSmall from "../src/assets/agents/ceo-small.webp";
import ceo from "../src/assets/agents/ceo.webp";
import { RolePickView, RolesView } from "../src/components/RolesView";

const pickCeo = fn();

const meta = {
  title: "Roles",
  component: RolesView,
  args: {
    name: "Bug Fixer",
    request: "Find out why it breaks, fix it, then prove it.",
    color: "orange",
    picture: bugFixer,
    onHold: fn(),
    children: (
      <>
        <RolePickView name="CEO" thumbnail={ceoSmall} shown={false} onPick={pickCeo} />
        <RolePickView name="Bug Fixer" thumbnail={bugFixerSmall} shown onPick={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof RolesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const BugFixer: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "Bug Fixer" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(canvas.getByRole("button", { name: "CEO" }));
    await expect(pickCeo).toHaveBeenCalled();
    await expect(args.onHold).toHaveBeenCalledWith(true);
  },
};

export const Ceo: Story = {
  args: {
    name: "CEO",
    request: "Ask me why we’re building this before anyone starts.",
    color: "yellow",
    picture: ceo,
    children: (
      <>
        <RolePickView name="CEO" thumbnail={ceoSmall} shown onPick={fn()} />
        <RolePickView name="Bug Fixer" thumbnail={bugFixerSmall} shown={false} onPick={fn()} />
      </>
    ),
  },
};
