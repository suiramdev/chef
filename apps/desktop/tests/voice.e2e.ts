import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test, type Page } from "@playwright/test";

import { createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText, steps } from "./model-server";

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

  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      "fixture:voice",
      steps(
        {
          chunks: [{ hold: "voice" }],
          toolCall: { name: "send_message", arguments: { text: "The **shelf** is stocked." } },
        },
        { text: "" },
      ),
    );

    fixture.server.script("fixture:thanks", steps({ text: "" }));

    const { window } = await fixture.launch();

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

    expect(fixture.server.requests.some((sent) => sent.kind === "conversation")).toBe(false);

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

    await fixture.server.waiting("voice");

    await expect(window.getByRole("status").filter({ hasText: "Lead is working" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("conversation-working.png"));
    fixture.server.release("voice");

    const speaking = window.getByRole("status").filter({ hasText: "Lead is speaking" });

    await expect(speaking).toBeVisible({ timeout: 30_000 });

    await desktop.screenshot(test.info().outputPath("conversation-agent.png"));

    expect(speech.spoken).toEqual(["The shelf is stocked."]);

    const thanked = microphone.talk(2);

    await expect(speaking).toHaveCount(0);

    await thanked;

    await expect(log).toContainText("Thank you.");

    const interruption = fixture.server.requests.findLast((sent) => sent.kind === "conversation");

    expect(interruption && lastUserText(interruption)).toContain("They interrupted you.");

    await window.getByRole("button", { name: "End", exact: true }).click();

    await expect(
      window.getByRole("button", { name: "Start voice conversation", exact: true }),
    ).toBeVisible();
  }).finally(speech.close);
});
