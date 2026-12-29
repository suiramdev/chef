import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  CheckLogView,
  CheckRowView,
  CheckSheetView,
  ChecksView,
  CheckStageView,
  NoChecksView,
} from "../../src/contributions/checks-view";

const openCheck = fn();
const retryLog = fn();
const openWeb = fn();

const meta = {
  title: "Contributions/Checks",
  component: ChecksView,
  args: {
    onFix: fn(),
    onRetry: fn(),
    children: (
      <CheckStageView title="Checks" count={3}>
        <CheckRowView state="success" name="typecheck" duration="1m 12s" onOpen={openCheck} />
        <CheckRowView state="pending" name="storybook" />
        <CheckRowView state="skipped" name="release" />
      </CheckStageView>
    ),
  },
} satisfies Meta<typeof ChecksView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole("button", { name: "Fix in a mission" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: /typecheck/ }));
    await expect(openCheck).toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: {
    failed: true,
    children: (
      <>
        <CheckStageView title="build" count={1}>
          <CheckRowView state="success" name="bundle" duration="48s" />
        </CheckStageView>
        <CheckStageView title="test" count={1}>
          <CheckRowView state="failure" name="unit" duration="2m 3s" onOpen={fn()} />
        </CheckStageView>
      </>
    ),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix in a mission" }));
    await expect(args.onFix).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Run failed again" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const Retrying: Story = { args: { failed: true, retrying: true, busy: true } };

export const NoChecks: Story = { render: () => <NoChecksView /> };

export const Log: Story = {
  args: {
    sheet: (
      <CheckSheetView open title="unit" onOpenWeb={openWeb} onClose={fn()}>
        <CheckLogView log={"$ bun test\n1 fail\nExpected 4 workers, received 3"} onRetry={fn()} />
      </CheckSheetView>
    ),
  },
  play: async ({ userEvent }) => {
    await expect(await screen.findByText(/received 3/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open on the web" }));
    await expect(openWeb).toHaveBeenCalled();
  },
};

export const LogLoading: Story = { render: () => <CheckLogView onRetry={fn()} /> };

export const LogEmpty: Story = { render: () => <CheckLogView log={null} onRetry={fn()} /> };

export const LogFailed: Story = {
  render: () => <CheckLogView error="GitHub didn’t answer in time." onRetry={retryLog} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retryLog).toHaveBeenCalled();
  },
};
