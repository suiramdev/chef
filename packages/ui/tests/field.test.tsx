import { FieldError } from "@chef/ui/components/field";
import { expect } from "storybook/test";
import { test } from "vitest";

import { render } from "./render";

test("shows a repeated error once", async () => {
  const { canvas } = render(
    <FieldError
      errors={[{ message: "Enter an email address." }, { message: "Enter an email address." }]}
    />,
  );

  await expect(canvas.getByRole("alert")).toHaveTextContent(/^Enter an email address\.$/);
});
