import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconSearch } from "@pixilui/icons/react/search";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Empty",
  component: Empty,
  render: (args) => (
    <div className="w-md rounded-container border border-dashed">
      <Empty {...args}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconKnowledge />
          </EmptyMedia>
          <EmptyTitle>No documents yet</EmptyTitle>
          <EmptyDescription>
            Create your first document or import an existing file to get started.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex gap-2">
            <Button>
              <IconAdd data-icon="inline-start" />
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
          <IconSearch />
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
          <IconKnowledge />
        </EmptyMedia>
        <EmptyTitle>No documents yet</EmptyTitle>
        <EmptyDescription>
          Create your first document or import an existing file to get started.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          <Button>
            <IconAdd data-icon="inline-start" />
            New document
          </Button>
          <Button variant="outline">Import</Button>
        </div>
      </EmptyContent>
    </Empty>
  ),
};
