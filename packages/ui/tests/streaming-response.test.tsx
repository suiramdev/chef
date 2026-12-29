import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { expect, userEvent, waitFor } from "storybook/test";
import { test } from "vitest";

import { render } from "./render";

test("opens and closes the sources", async () => {
  const { canvas } = render(
    <StreamingResponse
      status="complete"
      sources={[
        { id: "local", title: "Local source note", domain: "Storybook", url: "#local-source" },
      ]}
    >
      <p>A response rendered through the published AgentUI surface.</p>
    </StreamingResponse>,
  );

  const sources = canvas.getByRole("button", { name: "1 source" });

  await expect(canvas.queryByRole("link", { name: /Local source note/ })).not.toBeInTheDocument();

  await userEvent.click(sources);

  await expect(sources).toHaveAttribute("aria-expanded", "true");

  await waitFor(() =>
    expect(canvas.getByRole("link", { name: /Local source note/ })).toBeVisible(),
  );

  await userEvent.keyboard("{Enter}");

  await expect(sources).toHaveAttribute("aria-expanded", "false");
  await expect(sources).toHaveFocus();

  await userEvent.tab();

  await expect(canvas.queryByRole("link", { name: /Local source note/ })).not.toBeInTheDocument();
});
