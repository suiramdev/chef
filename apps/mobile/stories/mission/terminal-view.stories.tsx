import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { StyleSheet, View } from "react-native";
import { expect, fn } from "storybook/test";

import { MissionTerminalView, NoTerminalView, ShellView } from "../../src/mission/terminal-view";
import { Chip } from "../../src/ui/controls";
import { Txt } from "../../src/ui/text";

const again = fn();
const scan = fn();

const styles = StyleSheet.create({ phone: { height: 420 }, output: { color: "#ffffff" } });

const output = (
  <Txt variant="mono" style={styles.output}>
    $ bun test
  </Txt>
);

const meta = {
  title: "Mission/Terminal",
  component: ShellView,
  args: { onAgain: again, onKey: fn(), children: output },
  decorators: [
    (Story) => (
      <View style={styles.phone}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof ShellView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Control C" }));
    await expect(args.onKey).toHaveBeenCalledWith("\u0003");
    await userEvent.click(canvas.getByRole("button", { name: "Up" }));
    await expect(args.onKey).toHaveBeenCalledWith("\u001b[A");
  },
};

export const Opening: Story = { args: { note: "Opening a shell…", children: undefined } };

export const Ended: Story = {
  args: { note: "The shell ended. Press Enter to start another.", again: "New shell" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New shell" }));
    await expect(again).toHaveBeenCalled();
  },
};

export const StoppedAnswering: Story = {
  args: { note: "The terminal stopped answering.", again: "Reconnect" },
};

export const SeveralRepositories: Story = {
  render: (args) => (
    <MissionTerminalView
      choices={
        <>
          <Chip label="chef" active onPress={fn()} />
          <Chip label="chef-catalog" onPress={fn()} />
        </>
      }
    >
      <ShellView {...args} />
    </MissionTerminalView>
  ),
};

export const Locked: Story = {
  render: () => <NoTerminalView reason="locked" server="Studio" onScan={scan} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Scan new code" }));
    await expect(scan).toHaveBeenCalled();
  },
};

export const Archived: Story = {
  render: () => <NoTerminalView reason="archived" server="Studio" onScan={fn()} />,
};
