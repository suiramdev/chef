import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Switch } from "@chef/ui/components/switch";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

type Orientation = NonNullable<ComponentProps<typeof Field>["orientation"]>;

const USERNAME_PATTERN = /^[a-z0-9]{3,}$/;

function ProfileForm({ orientation }: { orientation: Orientation }) {
  const id = useId();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("ada");
  const [publicProfile, setPublicProfile] = useState(true);
  const usernameInvalid = !USERNAME_PATTERN.test(username);

  return (
    <div className="flex w-md flex-col gap-6">
      <FieldSet>
        <FieldLegend>Profile</FieldLegend>
        <FieldDescription>This information appears on your public page.</FieldDescription>
        <FieldGroup>
          <Field orientation={orientation}>
            <FieldLabel htmlFor={`${id}-name`}>Full name</FieldLabel>
            <Input
              id={`${id}-name`}
              placeholder="Ada Lovelace"
              aria-describedby={`${id}-name-help`}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <FieldDescription id={`${id}-name-help`}>
              Use the name people know you by.
            </FieldDescription>
          </Field>
          <Field orientation={orientation} data-invalid={usernameInvalid}>
            <FieldLabel htmlFor={`${id}-username`}>Username</FieldLabel>
            <Input
              id={`${id}-username`}
              aria-invalid={usernameInvalid}
              aria-describedby={usernameInvalid ? `${id}-username-error` : `${id}-username-help`}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            {usernameInvalid ? (
              <FieldError id={`${id}-username-error`}>
                Use at least 3 lowercase letters or numbers.
              </FieldError>
            ) : (
              <FieldDescription id={`${id}-username-help`}>
                Lowercase letters and numbers only.
              </FieldDescription>
            )}
          </Field>
          <Field orientation={orientation} data-disabled="true">
            <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
            <Input
              id={`${id}-email`}
              type="email"
              disabled
              defaultValue="ada@example.com"
              aria-describedby={`${id}-email-help`}
            />
            <FieldDescription id={`${id}-email-help`}>
              Managed by your administrator.
            </FieldDescription>
          </Field>
          <FieldSeparator />
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor={`${id}-public`}>Public profile</FieldLabel>
              <FieldDescription>Anyone with the link can view your profile.</FieldDescription>
            </FieldContent>
            <Switch
              id={`${id}-public`}
              checked={publicProfile}
              onCheckedChange={setPublicProfile}
            />
          </Field>
        </FieldGroup>
      </FieldSet>
      <p role="status" className="text-body text-muted-foreground">
        {name || "Anonymous"} (@{username}), {publicProfile ? "public" : "private"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Field",
  component: Field,
  render: ({ orientation }) => <ProfileForm orientation={orientation ?? "vertical"} />,
  args: { orientation: "vertical" },
  argTypes: {
    orientation: { control: "select", options: ["vertical", "horizontal", "responsive"] },
  },
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Profile: Story = {
  play: async ({ canvas }) => {
    const name = canvas.getByLabelText("Full name");
    await expect(name).toHaveAccessibleDescription("Use the name people know you by.");
    await userEvent.type(name, "Ada Lovelace");
    await expect(canvas.getByRole("status")).toHaveTextContent("Ada Lovelace (@ada), public");

    const username = canvas.getByLabelText("Username");
    await expect(username).toHaveAttribute("aria-invalid", "false");
    await expect(username).toHaveAccessibleDescription("Lowercase letters and numbers only.");
    await userEvent.type(username, " L");
    await expect(username).toHaveAttribute("aria-invalid", "true");
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Use at least 3 lowercase letters or numbers.",
    );

    await expect(username).toHaveAccessibleDescription(
      "Use at least 3 lowercase letters or numbers.",
    );

    await userEvent.clear(username);
    await userEvent.type(username, "ada42");
    await expect(username).toHaveAttribute("aria-invalid", "false");
    await expect(canvas.queryByRole("alert")).not.toBeInTheDocument();

    const email = canvas.getByLabelText("Email");
    await expect(email).toBeDisabled();
    await expect(email).toHaveAccessibleDescription("Managed by your administrator.");

    await userEvent.click(canvas.getByRole("switch", { name: "Public profile" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Ada Lovelace (@ada42), private");
  },
};

export const Horizontal: Story = { args: { orientation: "horizontal" } };

function ThemeChoice({
  value,
  title,
  children,
}: {
  value: string;
  title: string;
  children: string;
}) {
  return (
    <FieldLabel htmlFor={`field-theme-${value}`}>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>{title}</FieldTitle>
          <FieldDescription>{children}</FieldDescription>
        </FieldContent>
        <RadioGroupItem id={`field-theme-${value}`} value={value} />
      </Field>
    </FieldLabel>
  );
}

export const ChoiceCards: Story = {
  render: () => (
    <FieldSet className="w-96">
      <FieldLegend variant="label">Theme</FieldLegend>
      <FieldDescription>Choose how the interface looks.</FieldDescription>
      <RadioGroup aria-label="Theme" defaultValue="system">
        <ThemeChoice value="light" title="Light">
          Bright surfaces for daytime work.
        </ThemeChoice>
        <ThemeChoice value="dark" title="Dark">
          Dim surfaces that are easy on the eyes.
        </ThemeChoice>
        <ThemeChoice value="system" title="System">
          Follow your device setting.
        </ThemeChoice>
      </RadioGroup>
    </FieldSet>
  ),
};

function LinkedField() {
  const [email, setEmail] = useState("");
  const invalid = !email.includes("@");

  return (
    <FieldGroup className="w-80">
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor="field-linked-email">Work email</FieldLabel>
        <Input
          id="field-linked-email"
          aria-invalid={invalid}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <FieldDescription>We send receipts here.</FieldDescription>
        {invalid ? <FieldError>Enter an email address.</FieldError> : null}
      </Field>
    </FieldGroup>
  );
}

export const LinkedDescriptions: Story = {
  render: () => <LinkedField />,
  play: async ({ canvas }) => {
    const email = canvas.getByLabelText("Work email");
    await expect(canvas.getByRole("alert")).toHaveTextContent("Enter an email address.");
    await expect(email).toHaveAccessibleDescription(
      "We send receipts here. Enter an email address.",
    );

    await userEvent.type(email, "ada@example.com");
    await expect(canvas.queryByRole("alert")).not.toBeInTheDocument();
    await expect(email).toHaveAccessibleDescription("We send receipts here.");
  },
};
