import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import path from "node:path";

import { decodeResponse, isPush, type Command, type Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect } from "effect";
import type { Page } from "playwright";
import WebSocket from "ws";

import { runEffect } from "./effect-runner";
import { choosePi, withPiDesktop } from "./pi-fixture";
import { messageText } from "./pi-model-server";

async function withCleanup<A>(body: () => Promise<A>, cleanup: () => Promise<void>) {
  return runEffect(Effect.promise(body).pipe(Effect.ensuring(Effect.promise(cleanup))));
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");
  return reply.snapshot;
}

async function otherClientRequest(dataDirectory: string, command: Command): Promise<Reply> {
  const client = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(path.join(dataDirectory, "daemon.sock")),
  });

  const id = randomUUID();

  return withCleanup(
    () =>
      new Promise<Reply>((resolve, reject) => {
        const deadline = AbortSignal.timeout(10_000);
        const abort = () => reject(new Error("Timed out waiting for the owned daemon"));
        deadline.addEventListener("abort", abort, { once: true });
        client.once("error", reject);
        client.once("close", () => {
          deadline.removeEventListener("abort", abort);
          reject(new Error("Daemon closed before its response"));
        });

        client.on("message", (bytes) =>
          Effect.try({
            try: () => decodeResponse(JSON.parse(bytes.toString())),
            catch: (cause) => cause,
          }).pipe(
            Effect.match({
              onFailure: reject,
              onSuccess: (reply) => {
                if (!isPush(reply) && reply.id === id) {
                  deadline.removeEventListener("abort", abort);
                  resolve(reply);
                }
              },
            }),
            Effect.runSync,
          ),
        );

        client.once("open", () => client.send(JSON.stringify({ id, command })));
      }),
    async () => client.terminate(),
  );
}

async function settledHistory(window: Page, threadId: string) {
  async function read() {
    const reply = await request(window, { type: "conversation", threadId, after: 0 });

    if (reply.type !== "conversation-state")
      throw new Error("Expected durable conversation history");

    return reply;
  }

  await expect
    .poll(
      async () =>
        (await read()).events.filter((event) => event.type === "run-status").at(-1)?.status,
    )
    .toBe("completed");

  return read();
}

test("renaming the Pi account discards Escape and collapse, then saves on Enter across a restart", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    let { window, account } = await pi.launch();

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const details = (name: string) =>
      window.getByRole("button", { name: `Account details for ${name}`, exact: true });

    const renameButton = (name: string) =>
      window.getByRole("button", { name: `Rename ${name}`, exact: true });

    await details(account.name).click();

    await expect(renameButton(account.name)).toBeEnabled();

    await renameButton(account.name).focus();
    await window.keyboard.press("Enter");
    const renameName = window.getByRole("textbox", {
      name: `Account name for ${account.name}`,
      exact: true,
    });

    await expect(renameName).toBeFocused();

    await renameName.fill("Discarded rename");
    await renameName.press("Escape");

    await expect(renameButton(account.name)).toBeFocused();

    expect(
      (await snapshot(window)).agentAccounts.find((item) => item.id === account.id)?.name,
    ).toBe(account.name);

    await window.keyboard.press("Enter");

    await expect(renameName).toBeFocused();

    await renameName.fill("Collapsed rename");
    await details(account.name).focus();
    await details(account.name).press("Enter");

    await expect(details(account.name)).toHaveAttribute("aria-expanded", "false");
    await expect(renameName).toBeHidden();
    await expect(details(account.name)).toBeFocused();

    await details(account.name).press("Space");

    await expect(details(account.name)).toHaveAttribute("aria-expanded", "true");
    await expect(renameName).toBeHidden();

    await renameButton(account.name).focus();
    await window.keyboard.press("Enter");

    await expect(renameName).toBeFocused();
    await expect(renameName).toHaveValue(account.name);

    await renameName.fill("Kitchen Pi");
    await renameName.press("Enter");

    await expect
      .poll(
        async () =>
          (await snapshot(window)).agentAccounts.find((item) => item.id === account.id)?.name,
      )
      .toBe("Kitchen Pi");

    await expect(renameButton("Kitchen Pi")).toBeFocused();

    await desktop.close();
    await desktop.stopDaemon();
    ({ window, account } = await pi.launch());

    expect(account.name).toBe("Kitchen Pi");

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(details("Kitchen Pi")).toBeVisible();

    const project = await request(window, { type: "create-project", name: "Renamed", sources: [] });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    await window.getByRole("link", { name: "New thread", exact: true }).click();

    await expect(window.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
      `Model: Kitchen Pi, Default (${pi.modelName})`,
    );
  });
});

test("account activation persists without cancelling its accepted Run", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const marker = `ACTIVATION_${randomUUID()}`;

    pi.server.script("Remember marker:", () => ({
      chunks: [{ hold: "activation" }, `Stored ${marker}`],
    }));

    pi.server.script("Repeat marker", (sent) => ({
      text: `Recalled ${sent.messages.some((message) => message.role === "assistant" && messageText(message).includes(`Stored ${marker}`)) ? marker : "nothing"}`,
    }));

    let { window, account: a } = await pi.launch();
    const project = await request(window, {
      type: "create-project",
      name: "Activation",
      sources: [],
    });

    if (project.type !== "project-created")
      throw new Error("Expected persisted activation Project");

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const details = () =>
      window.getByRole("button", { name: `Account details for ${a.name}`, exact: true });

    const toggle = () => window.getByRole("switch", { name: `Use ${a.name}`, exact: true });

    await expect(details()).toContainText("Connected · Billed by each provider", {
      timeout: 20_000,
    });

    await toggle().focus();
    await window.keyboard.press("Space");

    await expect(toggle()).not.toBeChecked();
    await expect(details()).toHaveAttribute("aria-expanded", "false");
    await expect(details()).toContainText("Connected · Billed by each provider");
    await expect(details()).toContainText("Disabled in Chef");
    await expect(
      window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
    ).toHaveCount(0);

    await details().click();

    await expect(
      window.getByRole("button", { name: `Rename ${a.name}`, exact: true }),
    ).toBeEnabled();

    await details().click();
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    await expect(toggle()).not.toBeChecked();

    await window.reload();

    await expect(toggle()).not.toBeChecked();

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(toggle()).not.toBeChecked();
    expect((await snapshot(window)).agentAccounts.find((value) => value.id === a.id)).toEqual({
      ...a,
      enabled: false,
    });

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const selector = window.getByRole("button", { name: /^Model: / });

    await expect(selector).toHaveAccessibleName("Model: No available provider");
    await expect(selector).toBeDisabled();

    await otherClientRequest(desktop.dataDirectory, {
      type: "set-agent-account-enabled",
      agentAccountId: a.id,
      enabled: true,
    });

    await choosePi(window);
    const draft = window.getByLabel("Prompt", { exact: true });
    await draft.fill("Keep my chosen account and draft");
    await otherClientRequest(desktop.dataDirectory, {
      type: "set-agent-account-enabled",
      agentAccountId: a.id,
      enabled: false,
    });

    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, ${pi.modelName}`);
    await expect(draft).toHaveText("Keep my chosen account and draft");
    await expect(draft).toBeEnabled();
    await expect(
      window.getByRole("button", { name: "Start conversation", exact: true }),
    ).toBeDisabled();

    await expect(
      window.getByRole("link", { name: "Open Provider settings", exact: true }),
    ).toBeVisible();

    await draft.fill("Edited while disabled");
    await draft.press("Enter");

    await expect(draft).toHaveText("Edited while disabled");

    const rejected = await request(window, {
      type: "start-conversation",
      projectId: project.projectId,
      agentAccountId: a.id,
      mode: "checkout",
      prompt: "Must not start while disabled",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    expect(rejected).toMatchObject({
      type: "error",
      field: "account",
      message: expect.stringMatching(/disabled/i),
    });

    expect((await snapshot(window)).threads).toEqual([]);

    await withCleanup(
      async () => {
        await otherClientRequest(desktop.dataDirectory, {
          type: "set-agent-account-enabled",
          agentAccountId: a.id,
          enabled: true,
        });

        await expect(draft).toHaveText("Edited while disabled");

        await draft.fill(`Remember marker: ${marker}`);
        await window.getByRole("button", { name: "Start conversation", exact: true }).click();
        await pi.server.waiting("activation");

        const thread = (await snapshot(window)).threads[0]!;

        expect(thread.agentAccountId).toBe(a.id);

        const running = await request(window, {
          type: "conversation",
          threadId: thread.id,
          after: 0,
        });

        if (running.type !== "conversation-state") throw new Error("Expected running conversation");

        expect(running.events.filter((event) => event.type === "run-status").at(-1)?.status).toBe(
          "running",
        );

        await otherClientRequest(desktop.dataDirectory, {
          type: "set-agent-account-enabled",
          agentAccountId: a.id,
          enabled: false,
        });

        await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled();

        const stillRunning = await request(window, {
          type: "conversation",
          threadId: thread.id,
          after: 0,
        });

        if (stillRunning.type !== "conversation-state") throw new Error("Expected accepted Run");

        expect(stillRunning.events).toEqual(running.events);

        pi.server.release("activation");
        const history = await settledHistory(window, thread.id);

        expect(
          history.events
            .filter((event) => event.type === "message-delta")
            .map((event) => event.text)
            .join(""),
        ).toContain(`Stored ${marker}`);

        const message = window.getByLabel("Message", { exact: true });
        await message.fill("Repeat marker");

        await expect(message).toBeEnabled();
        await expect(
          window.getByRole("button", { name: "Send message", exact: true }),
        ).toBeDisabled();

        await message.press("Enter");

        await expect(message).toHaveText("Repeat marker");

        const deniedFollowup = await request(window, {
          type: "send-message",
          threadId: thread.id,
          prompt: "Must not reserve a follow-up",
          context: { mentions: [], attachmentIds: [] },
          model: null,
          effort: null,
          approvalMode: "ask",
        });

        expect(deniedFollowup).toMatchObject({
          type: "error",
          field: "account",
          message: expect.stringMatching(/disabled/i),
        });

        expect(
          await request(window, { type: "conversation", threadId: thread.id, after: 0 }),
        ).toMatchObject({
          type: "conversation-state",
          thread: history.thread,
          events: history.events,
          cursor: history.cursor,
          watermark: history.watermark,
        });

        await window.getByRole("button", { name: "Enable account", exact: true }).click();

        await expect
          .poll(
            async () =>
              (await snapshot(window)).agentAccounts.find((value) => value.id === a.id)?.enabled,
          )
          .toBe(true);

        await expect(message).toHaveText("Repeat marker");
        await expect(
          window.getByRole("button", { name: "Send message", exact: true }),
        ).toBeEnabled();

        await message.press("Enter");

        await expect
          .poll(async () => {
            const reply = await request(window, {
              type: "conversation",
              threadId: thread.id,
              after: 0,
            });

            return reply.type === "conversation-state"
              ? reply.events.filter(
                  (event) => event.type === "run-status" && event.status === "completed",
                ).length
              : 0;
          })
          .toBe(2);

        const recovered = await settledHistory(window, thread.id);

        expect(
          recovered.events
            .filter((event) => event.type === "message-delta")
            .map((event) => event.text)
            .join(""),
        ).toContain(`Recalled ${marker}`);

        expect(
          (await snapshot(window)).threads.find((value) => value.id === thread.id)?.agentAccountId,
        ).toBe(a.id);
      },
      async () => pi.server.release("activation"),
    );
  });
});
