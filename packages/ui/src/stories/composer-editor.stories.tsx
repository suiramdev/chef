import { ComposerEditor } from "@chef/ui/components/composer-editor";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

const meta = {
  title: "Primitives/Composer Editor",
  component: ComposerEditor,
  args: { "aria-label": "Message", placeholder: "Write a message…", onSubmit: fn() },
  decorators: [
    (Story) => (
      <div className="w-96 rounded-container border">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ComposerEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Submitting: Story = {
  play: async ({ canvas, args }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await userEvent.click(input);
    await userEvent.keyboard("First{Shift>}{Enter}{/Shift}Second");
    await expect(args.onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledTimes(1);
    await expect(input).toHaveTextContent("FirstSecond");
  },
};

export const EnterWithoutSubmit: Story = {
  render: () => <ComposerEditor aria-label="Prompt" />,
  play: async ({ canvas }) => {
    const prompt = canvas.getByLabelText("Prompt");

    await userEvent.click(prompt);
    await userEvent.keyboard("First{Enter}Second");
    await waitFor(() => expect(prompt.querySelectorAll("br")).toHaveLength(1));
    await expect(prompt).toHaveTextContent("FirstSecond");
  },
};

export const Markdown: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await userEvent.click(input);
    await userEvent.keyboard("Publish a **major** from `beta` now");
    await expect(within(input).getByText("major").closest("strong")).not.toBeNull();
    await expect(within(input).getByText("beta").closest("code")).not.toBeNull();
  },
};

export const Suggestion: Story = {
  args: { suggestion: "Run the tests, then open a pull request" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Tab")).toBeVisible();
  },
};

export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Message" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Message" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
