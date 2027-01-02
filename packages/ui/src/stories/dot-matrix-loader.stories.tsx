import { loaders } from "@chef/ui/components/dot-matrix-loader";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = { title: "Primitives/Dot Matrix Loader" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const AllLoaders: Story = {
  render: () => (
    <ul className="grid grid-cols-4 gap-3">
      {loaders.map(({ name, title, Component }) => (
        <li
          key={name}
          className="flex flex-col items-center gap-2 rounded-control border px-3 py-4 text-center"
        >
          <Component fit dotSize={4} cellPadding={2} aria-label={title} className="size-8" />
          <span className="text-body">{title}</span>
          <span className="font-mono text-caption text-muted-foreground">{name}</span>
        </li>
      ))}
    </ul>
  ),
};
