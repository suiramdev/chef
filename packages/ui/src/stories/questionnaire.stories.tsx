import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@chef/ui/components/questionnaire";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

type SurveyProps = Pick<ComponentProps<typeof Questionnaire>, "shortcuts">;

function PreferencesSurvey({ shortcuts }: SurveyProps) {
  const [result, setResult] = useState("Not submitted yet");

  return (
    <div className="flex w-104 flex-col gap-4">
      <Questionnaire
        shortcuts={shortcuts}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const theme = data.get("theme");
          const picked = data.getAll("features");
          const nickname = data.get("nickname");
          setResult(
            [
              `Theme: ${theme ? String(theme) : "skipped"}`,
              `Features: ${picked.length ? picked.join(", ") : "skipped"}`,
              `Nickname: ${nickname ? String(nickname) : "skipped"}`,
            ].join(" · "),
          );
        }}
      >
        <QuestionnaireProgress />
        <QuestionnaireItem name="theme" required>
          <QuestionnaireTitle>Which theme do you prefer?</QuestionnaireTitle>
          <QuestionnaireDescription>You can change it later in settings.</QuestionnaireDescription>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="Light">
              Light
              <QuestionnaireChoiceDescription>
                Bright surfaces for daytime work
              </QuestionnaireChoiceDescription>
            </QuestionnaireChoice>
            <QuestionnaireChoice value="Dark">
              Dark
              <QuestionnaireChoiceDescription>
                Easier on the eyes at night
              </QuestionnaireChoiceDescription>
            </QuestionnaireChoice>
            <QuestionnaireChoice value="System">
              System
              <QuestionnaireChoiceDescription>
                Follow the operating system
              </QuestionnaireChoiceDescription>
            </QuestionnaireChoice>
          </QuestionnaireChoices>
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireItem name="features" multiple>
          <QuestionnaireTitle>Which features do you use?</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="Notifications">Notifications</QuestionnaireChoice>
            <QuestionnaireChoice value="Keyboard shortcuts">Keyboard shortcuts</QuestionnaireChoice>
            <QuestionnaireChoice value="Sync across devices">
              Sync across devices
            </QuestionnaireChoice>
          </QuestionnaireChoices>
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireItem name="nickname">
          <QuestionnaireTitle>What should we call you?</QuestionnaireTitle>
          <QuestionnaireInput aria-label="Nickname" placeholder="e.g. Alex" />
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnairePrevious />
          <QuestionnaireSkip />
          <QuestionnaireNext />
          <QuestionnaireSubmit />
        </QuestionnaireActions>
      </Questionnaire>
      <p role="status" className="text-body text-muted-foreground">
        {result}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Questionnaire",
  component: Questionnaire,
  args: { shortcuts: "letters" },
  argTypes: {
    shortcuts: {
      control: "select",
      options: ["none", "letters", "numbers"],
      mapping: { none: undefined },
    },
  },
  render: ({ shortcuts }) => <PreferencesSurvey shortcuts={shortcuts} />,
} satisfies Meta<typeof Questionnaire>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Answering: Story = {
  play: async ({ canvas }) => {
    const progress = canvas.getByRole("progressbar", { name: "Questionnaire progress" });
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 1 of 3");
    await expect(canvas.getByRole("group", { name: "Which theme do you prefer?" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Previous" })).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "Next" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Choose an answer to continue.",
    );

    await expect(progress).toHaveAttribute("aria-valuetext", "Question 1 of 3");

    const dark = canvas.getByRole("radio", { name: /^Dark/ });
    await userEvent.click(dark);
    await expect(dark).toBeChecked();
    await waitFor(() => expect(canvas.queryByRole("alert")).toBeNull());

    await userEvent.click(canvas.getByRole("button", { name: "Next" }));
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 2 of 3");
    const featuresGroup = canvas.getByRole("group", { name: "Which features do you use?" });
    await waitFor(() => expect(featuresGroup).toHaveFocus());

    await userEvent.keyboard("a");
    await userEvent.keyboard("c");
    const notifications = canvas.getByRole("checkbox", { name: "Notifications" });
    const sync = canvas.getByRole("checkbox", { name: "Sync across devices" });
    await expect(notifications).toBeChecked();
    await expect(canvas.getByRole("checkbox", { name: "Keyboard shortcuts" })).not.toBeChecked();
    await expect(sync).toBeChecked();
    await expect(sync).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 3 of 3");
    const nicknameGroup = canvas.getByRole("group", { name: "What should we call you?" });
    await waitFor(() => expect(nicknameGroup).toHaveFocus());

    await userEvent.keyboard("{ArrowLeft}");
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 2 of 3");
    await expect(canvas.getByRole("checkbox", { name: "Notifications" })).toBeChecked();
    await userEvent.click(canvas.getByRole("button", { name: "Next" }));
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 3 of 3");

    await userEvent.type(canvas.getByRole("textbox", { name: "Nickname" }), "Alex{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Theme: Dark · Features: Notifications, Sync across devices · Nickname: Alex",
    );
  },
};

export const SkippingOptional: Story = {
  play: async ({ canvas }) => {
    const progress = canvas.getByRole("progressbar", { name: "Questionnaire progress" });
    const light = canvas.getByRole("radio", { name: /^Light/ });
    await userEvent.click(light);
    await userEvent.keyboard("{Enter}");
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 2 of 3");

    await userEvent.click(canvas.getByRole("button", { name: "Skip" }));
    await expect(progress).toHaveAttribute("aria-valuetext", "Question 3 of 3");
    await expect(canvas.getByRole("button", { name: "Submit" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Next" })).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "Skip" }));
    await waitFor(() =>
      expect(canvas.getByRole("status")).toHaveTextContent(
        "Theme: Light · Features: skipped · Nickname: skipped",
      ),
    );
  },
};

export const NumberShortcuts: Story = { args: { shortcuts: "numbers" } };
