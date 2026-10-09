import { IconAsterisk } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAsterisk";
import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconLightning } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLightning";
import {
  Composer,
  ComposerControl,
  ComposerControlSeparator,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerInput,
  ComposerSubmit,
} from "@chef/ui/components/composer";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

function ComposerDemo({ disabled = false }: { disabled?: boolean }) {
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [fast, setFast] = useState(false);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  return (
    <div className="flex w-full max-w-2xl flex-col gap-3">
      <p role="status" className="text-sm text-muted-foreground">
        {running ? `Running: ${lastPrompt}` : lastPrompt ? "Idle" : "No message sent"}
      </p>
      <Composer
        render={
          <form
            onSubmit={(event) => {
              event.preventDefault();

              if (prompt.trim().length === 0) return;
              setLastPrompt(prompt.trim());
              setPrompt("");
              setRunning(true);
            }}
          />
        }
      >
        <ComposerInput
          aria-label="Message"
          placeholder="Ask Chef to build, fix, or explain…"
          value={prompt}
          disabled={disabled}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <ComposerFooter>
          <ComposerFooterStart>
            <ComposerControl icon={<IconAsterisk />} chevron disabled={disabled}>
              Sonnet 4.5
            </ComposerControl>
            <ComposerControlSeparator />
            <ComposerControl icon={<IconBrain />} chevron disabled={disabled}>
              High
            </ComposerControl>
            <ComposerControl
              icon={<IconLightning />}
              aria-pressed={fast}
              disabled={disabled}
              onClick={() => setFast((value) => !value)}
            >
              Fast
            </ComposerControl>
          </ComposerFooterStart>
          <ComposerFooterEnd>
            {running ? (
              <ComposerSubmit mode="stop" label="Stop run" onStop={() => setRunning(false)} />
            ) : (
              <ComposerSubmit
                mode="send"
                label="Send message"
                disabled={disabled || prompt.trim().length === 0}
              />
            )}
          </ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </div>
  );
}

const meta = {
  title: "Primitives/Composer",
  component: ComposerDemo,
  args: { disabled: false },
  parameters: { layout: "padded" },
} satisfies Meta<typeof ComposerDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overview: Story = {};

export const SendAndStop: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Message" });
    const send = canvas.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();

    const initialHeight = input.getBoundingClientRect().height;
    await userEvent.click(input);
    await userEvent.type(
      input,
      "Refactor the session store{Enter}Keep the API{Enter}Add tests{Enter}Then summarize{Enter}Thanks",
    );

    await waitFor(() =>
      expect(input.getBoundingClientRect().height).toBeGreaterThan(initialHeight),
    );

    await expect(send).toBeEnabled();

    await userEvent.click(send);
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Running: Refactor the session store",
    );

    await expect(input).toHaveValue("");
    const stop = await canvas.findByRole("button", { name: "Stop run" });
    await expect(stop).toHaveAttribute("type", "button");

    await userEvent.click(stop);
    await expect(canvas.getByRole("status")).toHaveTextContent("Idle");
    await expect(canvas.getByRole("button", { name: "Send message" })).toHaveAttribute(
      "type",
      "submit",
    );
  },
};

export const ToggleControl: Story = {
  play: async ({ canvas }) => {
    const fast = canvas.getByRole("button", { name: "Fast" });
    await expect(fast).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(fast);
    await expect(fast).toHaveAttribute("aria-pressed", "true");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Message" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Send message" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Sonnet 4.5" })).toBeDisabled();
  },
};
