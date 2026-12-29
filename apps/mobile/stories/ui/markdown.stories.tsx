import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect } from "storybook/test";

import { CodeBlock, Markdown } from "../../src/ui/markdown";

const meta = {
  title: "UI/Markdown",
  component: Markdown,
  args: {
    text: "The scaling test **passes** now. It read `servings` as _text_, ~~not a number~~.",
  },
} satisfies Meta<typeof Markdown>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Paragraph: Story = {};

export const Headings: Story = { args: { text: "# Summary\n\n## Changes\n\n### Tests\n\n---" } };

export const Lists: Story = {
  args: {
    text: "- Read the test\n- Fix the parser\n\n1. Run it\n2. Commit\n\n- [x] Tests pass\n- [ ] Reviewed",
  },
};

export const Quote: Story = { args: { text: "> Servings must be a number." } };

export const Table: Story = {
  args: { text: "| File | Lines |\n| --- | --- |\n| scale.ts | 12 |\n| scale.test.ts | 40 |" },
};

export const Link: Story = {
  args: { text: "Read the [documentation](https://github.com/suiramdev/chef)." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "documentation" })).toBeVisible();
  },
};

export const Code: Story = {
  args: { text: "```ts\nconst servings = Number(input);\n```" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Copy code" })).toBeVisible();
  },
};

export const CodeWithoutLanguage: Story = { render: () => <CodeBlock text="bun run test" /> };
