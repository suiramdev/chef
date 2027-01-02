import { Button } from "@chef/ui/components/button";
import {
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
} from "@chef/ui/components/button-group";
import { Input } from "@chef/ui/components/input";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconBold } from "@pixilui/icons/react/bold";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconItalic } from "@pixilui/icons/react/italic";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconUnderline } from "@pixilui/icons/react/underline";
import { IconUndo } from "@pixilui/icons/react/undo";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Button Group",
  component: ButtonGroup,
  args: { orientation: "horizontal" },
  argTypes: {
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
  },
  render: (args) => (
    <ButtonGroup {...args} aria-label="Text formatting">
      <WithTooltip label="Bold">
        <Button variant="outline" size="icon" aria-label="Bold">
          <IconBold />
        </Button>
      </WithTooltip>
      <WithTooltip label="Italic">
        <Button variant="outline" size="icon" aria-label="Italic">
          <IconItalic />
        </Button>
      </WithTooltip>
      <WithTooltip label="Underline">
        <Button variant="outline" size="icon" aria-label="Underline">
          <IconUnderline />
        </Button>
      </WithTooltip>
    </ButtonGroup>
  ),
} satisfies Meta<typeof ButtonGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Formatting: Story = {};

export const Vertical: Story = { args: { orientation: "vertical" } };

export const WithSeparator: Story = {
  render: (args) => (
    <ButtonGroup {...args} aria-label="Save options">
      <Button variant="secondary">Save</Button>
      <ButtonGroupSeparator />
      <WithTooltip label="More save options">
        <Button variant="secondary" size="icon" aria-label="More save options">
          <IconDisclosure />
        </Button>
      </WithTooltip>
    </ButtonGroup>
  ),
};

export const WithText: Story = {
  render: (args) => (
    <ButtonGroup {...args}>
      <ButtonGroupText render={<label htmlFor="button-group-website" />}>https://</ButtonGroupText>
      <Input id="button-group-website" placeholder="example.com" />
      <Button variant="outline">Visit</Button>
    </ButtonGroup>
  ),
};

export const Nested: Story = {
  render: (args) => (
    <ButtonGroup {...args} aria-label="Editor toolbar">
      <ButtonGroup aria-label="History">
        <WithTooltip label="Undo">
          <Button variant="outline" size="icon" aria-label="Undo">
            <IconUndo />
          </Button>
        </WithTooltip>
        <WithTooltip label="Redo">
          <Button variant="outline" size="icon" aria-label="Redo">
            <IconRegenerate />
          </Button>
        </WithTooltip>
      </ButtonGroup>
      <ButtonGroup aria-label="Text formatting">
        <WithTooltip label="Bold">
          <Button variant="outline" size="icon" aria-label="Bold">
            <IconBold />
          </Button>
        </WithTooltip>
        <WithTooltip label="Italic">
          <Button variant="outline" size="icon" aria-label="Italic">
            <IconItalic />
          </Button>
        </WithTooltip>
      </ButtonGroup>
    </ButtonGroup>
  ),
};
