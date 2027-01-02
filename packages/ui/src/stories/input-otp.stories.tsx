import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@chef/ui/components/input-otp";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState } from "react";
import { expect, userEvent } from "storybook/test";

const CODE_LENGTH = 6;
const DIGITS_ONLY = "^\\d+$";

function VerificationCode({ disabled = false }: { disabled?: boolean }) {
  const id = useId();
  const [code, setCode] = useState("");

  return (
    <div className="flex flex-col gap-3">
      <Label htmlFor={id}>Verification code</Label>
      <InputOTP
        id={id}
        maxLength={CODE_LENGTH}
        pattern={DIGITS_ONLY}
        disabled={disabled}
        value={code}
        onChange={setCode}
      >
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
          <InputOTPSlot index={2} />
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          <InputOTPSlot index={3} />
          <InputOTPSlot index={4} />
          <InputOTPSlot index={5} />
        </InputOTPGroup>
      </InputOTP>
      <p role="status" className="text-body text-muted-foreground">
        {code.length === CODE_LENGTH
          ? `Code ${code} ready`
          : `${code.length} of ${CODE_LENGTH} digits`}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Input OTP",
  component: InputOTP,
  render: ({ disabled }) => <VerificationCode disabled={disabled} />,
  args: { maxLength: CODE_LENGTH, disabled: false, children: undefined },
  argTypes: {
    disabled: { control: "boolean" },
    maxLength: { control: false },
    value: { control: false },
    onChange: { control: false },
    children: { control: false },
  },
} satisfies Meta<typeof InputOTP>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Verification code");
    await expect(canvas.getByRole("status")).toHaveTextContent("0 of 6 digits");
    await userEvent.click(input);
    await userEvent.keyboard("12a3");
    await expect(input).toHaveValue("123");
    await expect(canvas.getByRole("status")).toHaveTextContent("3 of 6 digits");
    await expect(canvas.getByText("2")).toBeVisible();
    await userEvent.keyboard("456");
    await expect(input).toHaveValue("123456");
    await expect(canvas.getByRole("status")).toHaveTextContent("Code 123456 ready");
    await userEvent.keyboard("{Backspace}");
    await expect(input).toHaveValue("12345");
    await expect(canvas.getByRole("status")).toHaveTextContent("5 of 6 digits");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Verification code");
    await expect(input).toBeDisabled();
    await userEvent.type(input, "123", { pointerEventsCheck: 0 });
    await expect(input).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("0 of 6 digits");
  },
};
