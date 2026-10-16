import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Empty",
  component: Empty,
  render: (args) => (
    <div className="w-md rounded-xl border border-dashed">
      <Empty {...args}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconFolder1 />
          </EmptyMedia>
          <EmptyTitle>No documents yet</EmptyTitle>
          <EmptyDescription>
            Create your first document or import an existing file to get started.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex gap-2">
            <Button>
              <IconPlusMedium data-icon="inline-start" />
              New document
            </Button>
            <Button variant="outline">Import</Button>
          </div>
        </EmptyContent>
      </Empty>
    </div>
  ),
} satisfies Meta<typeof Empty>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoDocuments: Story = {};

export const NoResults: Story = {
  render: (args) => (
    <Empty {...args} className="w-md">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconMagnifyingGlass />
        </EmptyMedia>
        <EmptyTitle>No results found</EmptyTitle>
        <EmptyDescription>
          Nothing matches your search. Try a different keyword or clear the filters.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="link">Clear filters</Button>
      </EmptyContent>
    </Empty>
  ),
};

export const Stack: Story = {
  render: (args) => (
    <Empty {...args} className="w-md">
      <EmptyHeader>
        <EmptyMedia variant="stack">
          <IconFolder1 />
        </EmptyMedia>
        <EmptyTitle>No documents yet</EmptyTitle>
        <EmptyDescription>
          Create your first document or import an existing file to get started.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          <Button>
            <IconPlusMedium data-icon="inline-start" />
            New document
          </Button>
          <Button variant="outline">Import</Button>
        </div>
      </EmptyContent>
    </Empty>
  ),
};
