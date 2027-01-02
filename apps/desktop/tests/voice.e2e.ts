import { once } from "node:events";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type { LiveEvent } from "../src/renderer/shared/lib/voice/live-connection";
import { createTeam, withPiDesktop } from "./pi-fixture";
import { lastUserText, steps } from "./pi-model-server";
import { startMission } from "./plugin-fixture";

function beep(seconds: number): Buffer {
  const rate = 16_000;
  const samples = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + samples * 2);

  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);

  for (let index = 0; index < samples; index += 1)
    wav.writeInt16LE(Math.round(Math.sin(index / 8) * 12_000), 44 + index * 2);

  return wav;
}

async function speechServer(transcripts: string[]) {
  const spoken: string[] = [];
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];

    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      if (request.url === "/v1/audio/speech") {
        spoken.push(JSON.parse(Buffer.concat(parts).toString()).input);
        response.end(beep(3));

        return;
      }

      response.setHeader("content-type", "application/json");

      if (request.url === "/v1/models") {
        response.end(JSON.stringify({ data: [{ id: "whisper-large" }, { id: "kokoro" }] }));

        return;
      }

      response.end(JSON.stringify({ text: transcripts.shift() ?? "" }));
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  // SAFETY: a server listening on a TCP port always reports an AddressInfo.
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/v1`,
    spoken,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function fakeMicrophone(window: Page) {
  const microphone = await window.evaluateHandle(() => {
    const context = new AudioContext();
    const heard = new GainNode(context, { gain: 0.5 });

    navigator.mediaDevices.getUserMedia = async () => {
      await context.resume();

      const capture = new MediaStreamAudioDestinationNode(context);

      heard.connect(capture);

      return capture.stream;
    };

    return {
      talk: (seconds: number) =>
        new Promise<void>((resolve) => {
          const voice = new OscillatorNode(context, { frequency: 220 });

          voice.connect(heard);
          voice.addEventListener("ended", () => resolve(), { once: true });
          voice.start();
          voice.stop(context.currentTime + seconds);
        }),
    };
  });

  return {
    talk: (seconds: number) => microphone.evaluate((fake, length) => fake.talk(length), seconds),
  };
}

test("Dictation fills the message box without sending it, and a conversation sends what you say and speaks the answer", async () => {
  test.setTimeout(180_000);

  const speech = await speechServer([
    "Check the shelf",
    "Stock the shelf. fixture:voice",
    "Thank you. fixture:thanks",
  ]);

  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      "fixture:voice",
      steps(
        {
          chunks: [{ hold: "voice" }],
          toolCall: { name: "send_message", arguments: { text: "The **shelf** is stocked." } },
        },
        { text: "" },
      ),
    );

    pi.server.script("fixture:thanks", steps({ text: "" }));

    const { window } = await pi.launch();

    await createTeam(window);

    const microphone = await fakeMicrophone(window);

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await window.getByRole("button", { name: "Dictate", exact: true }).click();
    await window.getByRole("button", { name: "Set up", exact: true }).click();

    await expect(
      window.getByRole("heading", { name: "Voice", exact: true, level: 1 }),
    ).toBeVisible();

    await expect(window.getByRole("button", { name: "Download TinyASR" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("voice-settings-local.png"));
    await window.getByRole("button", { name: "Speech server", exact: true }).click();
    await window.getByLabel("Address").fill(speech.url);
    await window.getByRole("button", { name: "Save", exact: true }).click();

    await expect
      .poll(() =>
        window.evaluate(async () => {
          const reply = await globalThis.window.chef.request({ type: "speech-status" });

          return reply.type === "speech-status" ? reply.status.settings.server.url : "";
        }),
      )
      .toBe(speech.url);

    await expect(window.locator('datalist option[value="kokoro"]')).toBeAttached();

    await desktop.screenshot(test.info().outputPath("voice-settings-server.png"));
    await window.getByRole("link", { name: "Chef home", exact: true }).click();

    const prompt = window.getByLabel("Prompt", { exact: true });

    await window.getByRole("button", { name: "Dictate", exact: true }).click();
    const stop = window.getByRole("button", { name: "Stop dictating", exact: true });

    await expect(stop).toBeVisible();

    const dictated = microphone.talk(2);

    await desktop.screenshot(test.info().outputPath("dictating.png"));

    await expect(window.getByRole("status").filter({ hasText: "Listening" })).toBeVisible();

    await dictated;

    await expect(prompt).toContainText("Check the shelf");

    await stop.click();

    await expect(prompt).toHaveText("Check the shelf");
    await expect(window.getByRole("button", { name: "Dictate", exact: true })).toBeVisible();

    expect(pi.server.requests.some((sent) => sent.kind === "conversation")).toBe(false);

    const lead = await window.evaluate(async () => {
      const reply = await globalThis.window.chef.request({ type: "snapshot" });

      return reply.type === "snapshot"
        ? reply.snapshot.bots.find((bot) => bot.name === "Lead")?.id
        : undefined;
    });

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, lead);

    await window.getByRole("button", { name: "Start voice conversation", exact: true }).click();

    await expect(window.getByRole("button", { name: "Mute", exact: true })).toBeVisible();

    const said = microphone.talk(2);

    await desktop.screenshot(test.info().outputPath("conversation-you.png"));
    await said;

    const log = window.getByRole("log", { name: "Messages", exact: true });

    await expect(log).toContainText("Stock the shelf.");

    await pi.server.waiting("voice");

    await expect(window.getByRole("status").filter({ hasText: "Lead is working" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("conversation-working.png"));
    pi.server.release("voice");

    const speaking = window.getByRole("status").filter({ hasText: "Lead is speaking" });

    await expect(speaking).toBeVisible({ timeout: 30_000 });

    await desktop.screenshot(test.info().outputPath("conversation-agent.png"));

    expect(speech.spoken).toEqual(["The shelf is stocked."]);

    const thanked = microphone.talk(2);

    await expect(speaking).toHaveCount(0);

    await thanked;

    await expect(log).toContainText("Thank you.");

    const interruption = pi.server.requests.findLast((sent) => sent.kind === "conversation");

    expect(interruption && lastUserText(interruption)).toContain("They interrupted you.");

    await window.getByRole("button", { name: "End", exact: true }).click();

    await expect(
      window.getByRole("button", { name: "Start voice conversation", exact: true }),
    ).toBeVisible();
  }).finally(speech.close);
});

const codex = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const log = process.env.CHEF_CODEX_LOG;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const results = {
  "account/read": { account: { type: "chatgpt" }, requiresOpenaiAuth: true },
  "config/read": { config: {} },
  "thread/start": { thread: { id: "thread" } },
};
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "thread/realtime/appendSpeech") appendFileSync(log, params.text + "\\n");
  if (id === undefined) return;
  send({ id, result: results[method] ?? {} });
  if (method === "thread/realtime/start")
    send({ method: "thread/realtime/sdp", params: { threadId: "thread", sdp: "answer" } });
});
`;

async function fakeCall(window: Page) {
  const call = await window.evaluateHandle(() => {
    const channel = new EventTarget();

    class FakePeer extends EventTarget {
      readonly connectionState = "connected";
      createDataChannel = () => channel;
      addTrack = () => undefined;
      createOffer = async () => ({ type: "offer", sdp: "offer" });
      setLocalDescription = async () => undefined;
      setRemoteDescription = async () => {
        channel.dispatchEvent(new Event("open"));
      };
      close = () => undefined;
    }

    Object.assign(globalThis, { RTCPeerConnection: FakePeer });

    return {
      send: (event: string) => channel.dispatchEvent(new MessageEvent("message", { data: event })),
      drop: () => channel.dispatchEvent(new Event("close")),
    };
  });

  return {
    send: (event: LiveEvent) =>
      call.evaluate((fake, data) => fake.send(data), JSON.stringify(event)),
    drop: () => call.evaluate((fake) => fake.drop()),
  };
}

test("In a GPT Live call, the mission's agent does what you ask, waits for your approval, and the voice gets its answer", async () => {
  test.skip(process.platform === "win32", "Uses a POSIX stand-in for Codex");
  test.setTimeout(180_000);

  await withPiDesktop(async (desktop, pi) => {
    const command = path.join(desktop.directory, "codex");
    const log = path.join(desktop.directory, "spoken.txt");

    await writeFile(command, codex);
    await writeFile(log, "");
    await chmod(command, 0o755);

    const spoken = async () => (await readFile(log, "utf8")).trim().split("\n").filter(Boolean);

    pi.server.script(
      "fixture:live",
      steps(
        { toolCall: { name: "bash", arguments: { command: "printf shelf" } } },
        { text: "The **shelf** is stocked." },
      ),
    );

    const { window } = await pi.launch({ CHEF_CODEX_PATH: command, CHEF_CODEX_LOG: log });

    await fakeMicrophone(window);

    const call = await fakeCall(window);
    const missionId = await startMission(window, "Voice");

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    const ask = window
      .getByRole("group", { name: "Approve agent actions", exact: true })
      .getByRole("button", { name: "Ask", exact: true });

    await ask.click();

    await expect(ask).toHaveAttribute("aria-pressed", "true");

    await window.evaluate(() => {
      location.hash = "/settings/voice";
    });

    await window.getByRole("button", { name: "GPT Live", exact: true }).click();

    await expect(window.getByText("on your ChatGPT plan")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("voice-settings-live.png"));
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const start = window.getByRole("button", { name: "Start voice conversation", exact: true });
    const status = (text: string) => window.getByRole("status").filter({ hasText: text });

    await start.click();

    await expect(status("Listening")).toBeVisible({ timeout: 30_000 });

    await call.send({
      type: "turn.created",
      turn: { id: "me", role: "user", transcript: "Stock the shelf" },
    });

    await expect(window.getByText("Stock the shelf", { exact: true })).toBeVisible();

    await call.send({ type: "turn.done", turn: { id: "me", role: "user" } });
    await call.send({
      type: "delegation.created",
      item: { id: "one", content: [{ text: "Stock the shelf. fixture:live" }] },
    });

    const approval = window.getByRole("region", { name: "Agent approval" });

    await expect(approval).toBeVisible({ timeout: 20_000 });

    await expect
      .poll(async () => (await spoken()).join(" "))
      .toContain("needs the user's approval");

    await desktop.screenshot(test.info().outputPath("live-call-approval.png"));

    expect(await spoken()).toHaveLength(1);

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect.poll(async () => (await spoken()).at(-1)).toBe("The shelf is stocked.");

    await call.send({ type: "turn.created", turn: { id: "agent", role: "assistant" } });

    await expect(status("is speaking")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("live-call-speaking.png"));
    await call.drop();

    await expect(window.getByText("The call was cut off.")).toBeVisible();
    await expect(start).toBeVisible();
  });
});
