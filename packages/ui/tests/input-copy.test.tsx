import { InputCopy } from "@chef/ui/components/input-copy";
import { expect, fn, spyOn, userEvent } from "storybook/test";
import { onTestFinished, test } from "vitest";

import { render } from "./render";

const value = "https://chef.example/pair?code=7KQ2-M9XD";

test("copies with the keyboard", async () => {
  const onCopy = fn();
  const { canvas } = render(
    <InputCopy
      value={value}
      label="Pairing link"
      variant="button"
      align="right"
      onCopy={onCopy}
      className="w-80"
    />,
  );

  const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  onTestFinished(() => write.mockRestore());
  await userEvent.tab();

  await expect(canvas.getByRole("button", { name: "Copy Pairing link" })).toHaveFocus();

  await userEvent.keyboard("{Enter}");

  await expect(await canvas.findByRole("button", { name: "Copied Pairing link" })).toHaveFocus();
  await expect(write).toHaveBeenCalledWith(value);
  await expect(onCopy).toHaveBeenCalledTimes(1);
});

test("reports a failed copy", async () => {
  const onCopy = fn();
  const { canvas } = render(
    <InputCopy
      value={value}
      label="Pairing link"
      variant="button"
      align="right"
      onCopy={onCopy}
      className="w-80"
    />,
  );

  const write = spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  const command = spyOn(document, "execCommand").mockReturnValue(false);
  onTestFinished(() => {
    write.mockRestore();
    command.mockRestore();
  });

  await userEvent.click(canvas.getByRole("button", { name: "Copy Pairing link" }));

  await expect(
    await canvas.findByRole("button", { name: "Copy failed Pairing link" }),
  ).toBeVisible();

  await expect(onCopy).not.toHaveBeenCalled();
});
