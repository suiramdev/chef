/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { AttachmentOwner } from "@chef/database";
import { attachmentByteLimit, type MessageAttachment } from "@chef/domain";

import { AttachmentService, type AttachmentDatabase } from "../src/threads/attachment-service";
import { ThreadError } from "../src/threads/errors";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

interface Row {
  attachment: MessageAttachment;
  missionId: string | null;
  threadId: string | null;
  createdAt: number;
}

function fakeDatabase() {
  const rows = new Map<string, Row>();
  const database: AttachmentDatabase = {
    stageAttachment: async (attachment: MessageAttachment, owner?: AttachmentOwner) => {
      rows.set(attachment.id, {
        attachment,
        missionId: owner?.kind === "mission" ? owner.missionId : null,
        threadId: owner?.kind === "chat" ? owner.threadId : null,
        createdAt: Date.now(),
      });
    },
    stagedAttachment: async (id: string) => {
      const row = rows.get(id);

      return row && row.missionId === null && row.threadId === null ? row.attachment : null;
    },
    missionAttachment: async (missionId: string, id: string) => {
      const row = rows.get(id);

      return row && row.missionId === missionId ? row.attachment : null;
    },
    chatAttachment: async (threadId: string, id: string) => {
      const row = rows.get(id);

      return row && row.threadId === threadId ? row.attachment : null;
    },
    discardUnsentAttachments: async (stagedBefore: Date, storedIds: readonly string[]) => {
      for (const [id, row] of rows)
        if (
          row.missionId === null &&
          row.threadId === null &&
          row.createdAt < stagedBefore.getTime()
        )
          rows.delete(id);

      return storedIds.filter((id) => !rows.has(id));
    },
  };

  return { rows, database };
}

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-attachments-"));
});

afterEach(async () => {
  setSystemTime();
  await rm(directory, { recursive: true, force: true });
});

test("staging sniffs images, keeps declared media types and rejects unreadable data", async () => {
  const { database } = fakeDatabase();
  const service = new AttachmentService(database, directory);

  const image = await service.stageAttachment({
    name: "shot",
    mediaType: "text/plain",
    data: png.toString("base64"),
  });

  const notes = await service.stageAttachment({
    name: "notes.txt",
    mediaType: "Text/Plain; charset=utf-8",
    data: Buffer.from("flour").toString("base64"),
  });

  const odd = await service.stageAttachment({
    name: "blob",
    mediaType: "not a type",
    data: Buffer.from("x").toString("base64"),
  });

  expect(image).toMatchObject({ name: "shot", mediaType: "image/png", size: png.length });
  expect(notes.mediaType).toBe("text/plain");
  expect(odd.mediaType).toBe("application/octet-stream");

  await expect(
    service.stageAttachment({ name: "bad.png", mediaType: "image/png", data: "abc" }),
  ).rejects.toThrow(new ThreadError("bad.png could not be read. Attach it again."));

  await expect(
    service.stageAttachment({
      name: "fake.png",
      mediaType: "image/png",
      data: Buffer.from("text").toString("base64"),
    }),
  ).rejects.toThrow("fake.png isn't a valid image.");

  const staged = await service.stagedAttachments([image.id, notes.id]);

  expect(staged.images).toEqual([{ mediaType: "image/png", base64: png.toString("base64") }]);
  expect(staged.others).toEqual([notes]);
  await expect(service.stagedAttachments([randomUUID()])).rejects.toThrow(
    "An attachment expired or was already sent. Attach the file again.",
  );
});

test("embedded local images are stored for the Mission and readable as its content", async () => {
  const { database } = fakeDatabase();
  const service = new AttachmentService(database, directory);
  const source = path.join(directory, "diagram.png");
  const hidden = path.join(directory, "hidden.png");
  await writeFile(source, png);
  await writeFile(hidden, png);

  const images = await service.keepEmbeddedFiles(
    { kind: "mission", missionId: "mission-1" },
    `Here: ![diagram](${source}) and ![missing](/nowhere.png)\n\`\`\`\n![hidden](${hidden})\n\`\`\``,
  );

  expect(images).toHaveLength(1);
  expect(images[0]).toMatchObject({
    source,
    attachment: { name: "diagram.png", mediaType: "image/png", size: png.length },
  });

  const id = images[0]!.attachment.id;

  expect(await service.attachmentContent({ kind: "mission", missionId: "mission-1" }, id)).toEqual({
    attachment: images[0]!.attachment,
    data: png.toString("base64"),
  });

  await expect(
    service.attachmentContent({ kind: "mission", missionId: "mission-2" }, id),
  ).rejects.toThrow("This attachment doesn't belong to this Mission.");

  await expect(service.stagedAttachments([id])).rejects.toThrow(ThreadError);
});

test("embedded videos and other files keep their type, and a broken image or an oversized file is left out", async () => {
  const { database } = fakeDatabase();
  const service = new AttachmentService(database, directory);

  const embed = async (name: string, content: Buffer) => {
    const source = path.join(directory, name);

    await writeFile(source, content);

    return `![${name}](<${source}>)`;
  };

  const text = await Promise.all([
    embed("demo.MP4", Buffer.from("video")),
    embed("voice note.mp3", Buffer.from("audio")),
    embed("report.pdf", Buffer.from("report")),
    embed("broken.png", Buffer.from("not an image")),
    embed("huge.mov", Buffer.alloc(attachmentByteLimit + 1)),
  ]);

  const files = await service.keepEmbeddedFiles(
    { kind: "chat", threadId: "thread-1" },
    text.join("\n"),
  );

  expect(files.map(({ attachment }) => [attachment.name, attachment.mediaType])).toEqual([
    ["demo.MP4", "video/mp4"],
    ["voice note.mp3", "audio/mpeg"],
    ["report.pdf", "application/octet-stream"],
  ]);
});

test("sweeping discards expired unsent attachments and orphaned directories", async () => {
  const { database } = fakeDatabase();
  const service = new AttachmentService(database, directory);
  const attachments = path.join(directory, "attachments");
  const orphan = randomUUID();
  await mkdir(path.join(attachments, orphan), { recursive: true });
  await mkdir(path.join(attachments, "not-an-id"), { recursive: true });

  const fresh = await service.stageAttachment({
    name: "notes.txt",
    mediaType: "text/plain",
    data: Buffer.from("flour").toString("base64"),
  });

  await service.sweepAttachments();

  expect((await readdir(attachments)).sort()).toEqual([fresh.id, "not-an-id"].sort());
  expect((await service.stagedAttachments([fresh.id])).others).toEqual([fresh]);

  setSystemTime(new Date(Date.now() + 25 * 60 * 60 * 1000));
  await service.sweepAttachments();

  expect(await readdir(attachments)).toEqual(["not-an-id"]);
  await expect(service.stagedAttachments([fresh.id])).rejects.toThrow(
    "An attachment expired or was already sent. Attach the file again.",
  );
});
