import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  CredentialDialogView,
  CredentialForm,
  EveryAgentIcon,
  NoAgentIcon,
} from "../../../../src/renderer/pages/settings/ui/CredentialDialogView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";

const changeName = fn();
const changeHolders = fn();
const submit = fn();

const meta = {
  title: "Settings/Credential",
  component: CredentialDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <CredentialForm
        editing={false}
        label=""
        labelLimit={64}
        name=""
        value=""
        replacedLabel={null}
        places={["here", "studio"]}
        placeName={(place) => (place === "here" ? "This Mac" : "Studio")}
        place="here"
        holders={["all", "none", "dev"]}
        holderName={(holder) =>
          holder === "all" ? "Every agent" : holder === "none" ? "No agent" : "Dev"
        }
        holderIcon={(holder) =>
          holder === "all" ? (
            <EveryAgentIcon />
          ) : holder === "none" ? (
            <NoAgentIcon />
          ) : (
            <AgentAvatar avatar="toque-fba634-crown" className="size-5 shrink-0" />
          )
        }
        chosenHolders={["dev"]}
        pending={false}
        labelProblem={null}
        nameProblem={null}
        valueProblem={null}
        holdersProblem={null}
        problem={null}
        onLabelChange={fn()}
        onNameChange={changeName}
        onValueChange={fn()}
        onPlaceChange={fn()}
        onHoldersChange={changeHolders}
        onSubmit={submit}
      />
    ),
  },
} satisfies Meta<typeof CredentialDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Adding: Story = {
  play: async () => {
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Label" })).toHaveFocus());
    await userEvent.type(screen.getByRole("textbox", { name: "Variable name" }), "s");
    await expect(changeName).toHaveBeenCalledWith("S");
    await expect(screen.getByLabelText("Value")).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show the value" }));
    await expect(screen.getByLabelText("Value")).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("combobox", { name: /Available to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Every agent" }));
    await expect(changeHolders).toHaveBeenCalledWith(["all"]);
  },
};

export const Editing: Story = {
  args: {
    children: (
      <CredentialForm
        editing
        label="Stripe API key"
        labelLimit={64}
        name="STRIPE_API_KEY"
        value=""
        replacedLabel={null}
        places={["here"]}
        placeName={() => "This Mac"}
        place="here"
        holders={["all"]}
        holderName={() => "Every agent"}
        holderIcon={() => <EveryAgentIcon />}
        chosenHolders={["all"]}
        pending={false}
        labelProblem={null}
        nameProblem={null}
        valueProblem={null}
        holdersProblem={null}
        problem={null}
        onLabelChange={fn()}
        onNameChange={fn()}
        onValueChange={fn()}
        onPlaceChange={fn()}
        onHoldersChange={fn()}
        onSubmit={submit}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByLabelText("Value")).toHaveAccessibleDescription(
      "Leave it empty to keep the saved value.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await expect(submit).toHaveBeenCalled();
  },
};

export const Replacing: Story = {
  args: {
    children: (
      <CredentialForm
        editing={false}
        label="Stripe key"
        labelLimit={64}
        name="STRIPE_API_KEY"
        value="sk_live"
        replacedLabel="Stripe API key"
        places={["here"]}
        placeName={() => "This Mac"}
        place="here"
        holders={["all", "dev"]}
        holderName={(holder) => (holder === "all" ? "Every agent" : "Dev")}
        holderIcon={() => <EveryAgentIcon />}
        chosenHolders={["dev"]}
        pending
        labelProblem={null}
        nameProblem={null}
        valueProblem={null}
        holdersProblem={null}
        problem={null}
        onLabelChange={fn()}
        onNameChange={fn()}
        onValueChange={fn()}
        onPlaceChange={fn()}
        onHoldersChange={fn()}
        onSubmit={fn()}
      />
    ),
  },
};

export const Problems: Story = {
  args: {
    children: (
      <CredentialForm
        editing={false}
        label=""
        labelLimit={64}
        name="1KEY"
        value=""
        replacedLabel={null}
        places={["here"]}
        placeName={() => "This Mac"}
        place="here"
        holders={["all"]}
        holderName={() => "Every agent"}
        holderIcon={() => <EveryAgentIcon />}
        chosenHolders={[]}
        pending={false}
        labelProblem="Enter a label."
        nameProblem="Start with a letter."
        valueProblem="Enter the value."
        holdersProblem="Choose at least one agent."
        problem="The local service didn’t answer."
        onLabelChange={fn()}
        onNameChange={fn()}
        onValueChange={fn()}
        onPlaceChange={fn()}
        onHoldersChange={fn()}
        onSubmit={fn()}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Label" })).toHaveAccessibleDescription(
      "Enter a label.",
    );

    await expect(
      screen.getByRole("combobox", { name: /Available to/ }),
    ).toHaveAccessibleDescription("Choose at least one agent.");
  },
};
