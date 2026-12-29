import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AvatarOptionView,
  AvatarSheetView,
  ColorOptionView,
  EditAgentView,
  MissingAgentView,
} from "../../../../../../src/screens/env/environmentId/agent/botId/edit-view";
import { AvatarView } from "../../../../../../src/ui/avatar-view";

const pickShape = fn();
const pickColor = fn();
const random = fn();

const meta = {
  title: "Screens/Agent/Edit",
  component: EditAgentView,
  args: {
    creating: false,
    server: "Studio",
    avatar: <AvatarView avatar="fox" size={92} />,
    name: "Dev",
    title: "Software developer",
    description: "Writes and reviews code",
    instructions: "Read the tests first. Never push to main.",
    model: "Claude Opus 5.5, High",
    asks: false,
    where: "All projects",
    skills: "All",
    connectors: "2",
    onSave: fn(),
    onAvatar: fn(),
    onName: fn(),
    onTitle: fn(),
    onDescription: fn(),
    onInstructions: fn(),
    onModel: fn(),
    onAsks: fn(),
    onWhere: fn(),
    onSkills: fn(),
    onConnectors: fn(),
  },
} satisfies Meta<typeof EditAgentView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editing: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("You mention it as @Dev")).toBeVisible();
    await userEvent.click(canvas.getByRole("switch", { name: "Always ask before acting" }));
    await expect(args.onAsks).toHaveBeenCalledWith(true);
    await userEvent.click(canvas.getByRole("button", { name: /Where it works/ }));
    await expect(args.onWhere).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalled();
  },
};

export const NewAgent: Story = {
  args: {
    creating: true,
    disabled: true,
    name: "",
    title: "",
    description: "",
    instructions: "",
    model: "Default",
    connectors: "None",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

export const Saving: Story = { args: { saving: true } };

export const ChoosingAvatar: Story = {
  args: {
    children: (
      <AvatarSheetView
        open
        avatar={<AvatarView avatar="fox" size={120} />}
        shapes={
          <>
            <AvatarOptionView label="Fox" chosen onPick={fn()}>
              <AvatarView avatar="fox" size={46} />
            </AvatarOptionView>
            <AvatarOptionView label="Chef" chosen={false} onPick={pickShape}>
              <AvatarView avatar="chef" size={46} />
            </AvatarOptionView>
          </>
        }
        colors={
          <>
            <ColorOptionView label="Orange" color="#f97316" chosen onPick={fn()} />
            <ColorOptionView label="Teal" color="#14b8a6" chosen={false} onPick={pickColor} />
          </>
        }
        eyes={
          <AvatarOptionView label="round" chosen onPick={fn()}>
            <AvatarView avatar="fox" size={46} />
          </AvatarOptionView>
        }
        onRandom={random}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("radio", { name: "Chef" }));
    await expect(pickShape).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "Teal" }));
    await expect(pickColor).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Random" }));
    await expect(random).toHaveBeenCalled();
  },
};

export const Missing: Story = { render: () => <MissingAgentView /> };
