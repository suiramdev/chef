import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { DiffExcerpt, DiffView } from "../../../../src/renderer/pages/contributions/ui/DiffView";

const patch = `@@ -1,5 +1,6 @@
 export function greet(name: string) {
-  return "Hello " + name;
+  const greeting = "Hello";
+  return \`\${greeting} \${name}\`;
 }
 
 greet("Sam");
`;

const meta = {
  title: "Contributions/Diff view",
  component: DiffView,
  args: { path: "src/greet.ts", patch },
} satisfies Meta<typeof DiffView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Unified: Story = {};

export const Split: Story = { args: { split: true } };

export const WithNote: Story = {
  args: {
    notes: ["new:3"],
    renderNote: (line, side) => (
      <p className="border-y bg-background p-4 font-sans">{`Note on ${side} line ${line}`}</p>
    ),
    onLine: fn(),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Note on new line 3")).toBeVisible();
  },
};

export const Unreadable: Story = {
  args: {
    patch: `${patch}diff --git a/src/wave.ts b/src/wave.ts
--- a/src/wave.ts
+++ b/src/wave.ts
${patch}`,
    fallback: <p>This file can’t be shown here.</p>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("This file can’t be shown here.")).toBeVisible();
  },
};

export const Excerpt: Story = {
  render: ({ path, patch: hunk }) => <DiffExcerpt path={path} hunk={hunk} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Lines of src/greet.ts" })).toBeVisible();
  },
};
