import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, useRef, useState } from "react";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  SkillEditorDialogView,
  SkillFormView,
} from "../../../../src/renderer/pages/marketplace/ui/SkillEditorDialogView";

const close = fn();

function Editor({
  name: initialName,
  description: initialDescription,
  content: initialContent,
  ...props
}: ComponentProps<typeof SkillFormView>) {
  const nameInput = useRef<HTMLInputElement>(null);
  const descriptionInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [content, setContent] = useState(initialContent);

  return (
    <SkillEditorDialogView onClose={close}>
      <SkillFormView
        {...props}
        nameInput={nameInput}
        name={name}
        onNameChange={setName}
        descriptionInput={descriptionInput}
        description={description}
        onDescriptionChange={setDescription}
        content={content}
        onContentChange={setContent}
      />
    </SkillEditorDialogView>
  );
}

const meta = {
  title: "Marketplace/Skill editor",
  component: SkillFormView,
  args: {
    nameInput: { current: null },
    name: "",
    nameLimit: 128,
    nameProblem: undefined,
    onNameChange: fn(),
    descriptionInput: { current: null },
    description: "",
    descriptionLimit: 1024,
    descriptionProblem: undefined,
    onDescriptionChange: fn(),
    content: "",
    contentLimit: 100_000,
    onContentChange: fn(),
    loading: false,
    pending: false,
    error: undefined,
    onCancel: fn(),
    onSubmit: fn(),
  },
  render: (args) => <Editor {...args} />,
} satisfies Meta<typeof SkillFormView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewSkill: Story = {
  play: async ({ args }) => {
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "review-pr");
    await expect(screen.getByText("Type /review-pr to mention it.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Create skill" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const Editing: Story = {
  args: {
    skill: "review-pr",
    directory: "~/.chef/skills/review-pr",
    name: "review-pr",
    description: "Reviews a pull request for correctness and style",
    content: "# Review a pull request\n\n1. Read the diff.",
  },
  play: async () => {
    await expect(await screen.findByRole("form", { name: "Edit review-pr" })).toBeInTheDocument();
    await expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    await expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  },
};

export const Loading: Story = {
  args: {
    skill: "review-pr",
    directory: "~/.chef/skills/review-pr",
    description: "Reviews a pull request for correctness and style",
    loading: true,
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Instructions" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  },
};

export const InvalidName: Story = {
  args: {
    name: "review pr",
    nameProblem: "Start with a letter or number, then use letters, numbers, - _ . or :",
  },
};

export const MissingDescription: Story = {
  args: { name: "review-pr", descriptionProblem: "Describe when agents should use this skill." },
};

export const Creating: Story = {
  args: { name: "review-pr", description: "Reviews a pull request", pending: true },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Create skill" })).toBeDisabled();
    await expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: {
    name: "review-pr",
    description: "Reviews a pull request",
    error: "Chef can’t write to this folder.",
  },
};
