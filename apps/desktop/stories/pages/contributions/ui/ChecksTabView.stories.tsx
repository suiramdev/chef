import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CheckLogView,
  CheckRowView,
  ChecksTabView,
  LoadingLogView,
  NoChecksView,
  StageView,
} from "../../../../src/renderer/pages/contributions/ui/ChecksTabView";

const fixTests = fn();

const failedLog = [
  "bun test v1.3.0",
  "\u001b[31m(fail)\u001b[0m keeps the sidebar in place",
  "Expected: 240",
  "Received: 0",
].join("\n");

const meta = {
  title: "Contributions/Checks tab",
  component: ChecksTabView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Checks",
    url: null,
    commit: "4f2c9ab",
    state: "success",
    failed: 0,
    onRetry: fn(),
    onFixAll: fn(),
    children: (
      <StageView stage="" title="Checks">
        <CheckRowView
          name="Lint"
          state="success"
          seconds={42}
          url="https://github.com/kitchen-dev/api/actions/runs/1"
        />
        <CheckRowView name="Unit tests" state="success" seconds={194} url={null} />
        <CheckRowView name="Deploy preview" state="skipped" url={null} />
      </StageView>
    ),
  },
} satisfies Meta<typeof ChecksTabView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Passed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /Lint/ })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Run failed jobs again" })).toBeNull();
  },
};

export const Failed: Story = {
  args: {
    state: "failure",
    failed: 2,
    children: (
      <StageView stage="" title="Checks">
        <CheckRowView
          name="Unit tests"
          state="failure"
          seconds={194}
          url="https://github.com/kitchen-dev/api/actions/runs/2"
          initiallyOpen
          log={<CheckLogView name="Unit tests" text={failedLog} />}
          onFix={fixTests}
        />
        <CheckRowView
          name="Types"
          state="failure"
          seconds={31}
          url="https://github.com/kitchen-dev/api/actions/runs/3"
          log={<LoadingLogView name="Types" />}
          onFix={fn()}
        />
      </StageView>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("region", { name: "Log of Unit tests" })).toHaveTextContent(
      "(fail) keeps the sidebar in place",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Fix in a mission" }));
    await expect(fixTests).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Run failed jobs again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Fix all 2 in a mission" }));
    await expect(args.onFixAll).toHaveBeenCalledOnce();

    const types = canvas.getByRole("button", { name: /Types/ });

    await userEvent.click(types);
    await expect(types).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Loading the log of Types…")).toBeInTheDocument();
  },
};

export const Retrying: Story = {
  args: {
    state: "failure",
    failed: 1,
    retrying: true,
    children: (
      <StageView stage="" title="Checks">
        <CheckRowView name="Unit tests" state="failure" seconds={194} url={null} onFix={fn()} />
      </StageView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Run failed jobs again" })).toBeDisabled();
  },
};

export const PipelineStages: Story = {
  args: {
    title: "Pipeline #812",
    url: "https://gitlab.com/kitchen/api/-/pipelines/812",
    state: "pending",
    children: (
      <>
        <StageView stage="build" title="Pipeline #812">
          <CheckRowView name="compile" state="success" seconds={75} url={null} />
        </StageView>
        <StageView stage="test" title="Pipeline #812">
          <CheckRowView name="unit" state="pending" url={null} />
        </StageView>
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "test" })).toBeVisible();
  },
};

export const LogProblems: Story = {
  args: {
    state: "failure",
    failed: 2,
    onRetry: undefined,
    onFixAll: undefined,
    children: (
      <StageView stage="" title="Checks">
        <CheckRowView
          name="Unit tests"
          state="failure"
          url="https://github.com/kitchen-dev/api/actions/runs/2"
          initiallyOpen
          log={
            <CheckLogView name="Unit tests" text={null} error="GitHub no longer has this log." />
          }
        />
        <CheckRowView
          name="Types"
          state="failure"
          url="https://github.com/kitchen-dev/api/actions/runs/3"
          initiallyOpen
          log={<CheckLogView name="Types" text={null} />}
        />
      </StageView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("GitHub no longer has this log.");
    await expect(canvas.getByText("There’s no log to show here.")).toBeVisible();
  },
};

export const NoChecks: Story = { render: () => <NoChecksView /> };
