import { randomUUID } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AttachmentOwner, Database } from "@chef/database";
import {
  attachmentByteLimit,
  attachmentCountLimit,
  type MessageAttachment,
  type MessageImage,
  UUID,
} from "@chef/domain";
import { Effect, Schema } from "effect";

import { agentImageMediaTypes, type AgentImage } from "../agents/request";
import { attempt, runPromise } from "../shared/errors";
import { fileMedia } from "../shared/media-types";
import { ThreadError } from "./errors";

const unsentAttachmentRetention = 24 * 60 * 60 * 1000;
export const embedGuidance = `To show the user a local file, such as a screenshot or a screen recording you captured, embed it in a message as a Markdown image with its absolute path, for example ![Settings page](/tmp/settings.png) or ![Checkout demo](/tmp/checkout.mp4). Chef displays images inline, plays video (mp4, mov, webm) and audio, and offers any other file to save. Each file can be up to ${attachmentByteLimit / (1024 * 1024)} MiB, with ${attachmentCountLimit} per message. Chef never loads remote media, so link to it instead.`;
export const messagesApiImageBase64Limit = 5_000_000;
const base64Pattern = /^[A-Za-z0-9+/]*={0,2}$/;
const mediaTypePattern = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const isAttachmentId = Schema.is(UUID);
export const isAgentImageMediaType = Schema.is(Schema.Literals(agentImageMediaTypes));
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function sniffImage(bytes: Buffer): AgentImage["mediaType"] | null {
  const header = bytes.subarray(0, 12).toString("latin1");

  if (bytes.subarray(0, 8).equals(pngSignature)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";

  return null;
}

const markdownEmbedPattern = /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\s*\)/g;

function localEmbedPaths(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?(?:```|$)/g, "").replace(/`[^`\n]*`/g, "");
  const paths = new Set<string>();

  for (const [, bracketed, bare] of prose.matchAll(markdownEmbedPattern)) {
    const path = localEmbedPath(bracketed ?? bare ?? "");

    if (path) paths.add(path);
    if (paths.size >= attachmentCountLimit) break;
  }

  return [...paths];
}

function localEmbedPath(source: string): string | null {
  return Effect.try(() =>
    source.startsWith("file://") ? fileURLToPath(source) : decodeURI(source),
  ).pipe(
    Effect.map((path) => (isAbsolute(path) ? path : null)),
    Effect.orElseSucceed(() => null),
    Effect.runSync,
  );
}

export function storedAttachmentName(name: string): string {
  const safe = name.replace(/[\p{Cc}/\\]/gu, "_");

  if (safe === "." || safe === "..") return "attachment";
  if (Buffer.byteLength(safe) <= 255) return safe;
  const extension = extname(safe);

  return `attachment${Buffer.byteLength(extension) <= 32 ? extension : ""}`;
}

export type AttachmentDatabase = Pick<
  Database,
  | "stageAttachment"
  | "stagedAttachment"
  | "missionAttachment"
  | "chatAttachment"
  | "discardUnsentAttachments"
>;

export class AttachmentService {
  constructor(
    private readonly database: AttachmentDatabase,
    private readonly dataDirectory: string,
  ) {}

  async stageAttachment(input: {
    name: string;
    mediaType: string;
    data: string;
  }): Promise<MessageAttachment> {
    if (input.data.length % 4 !== 0 || !base64Pattern.test(input.data))
      throw new ThreadError(`${input.name} could not be read. Attach it again.`, "attachment");

    const bytes = Buffer.from(input.data, "base64");

    if (bytes.length > attachmentByteLimit)
      throw new ThreadError(
        `${input.name} is larger than ${attachmentByteLimit / (1024 * 1024)} MiB.`,
        "attachment",
      );

    const declared = (input.mediaType.split(";", 1)[0] ?? "").trim().toLowerCase();
    const sniffed = sniffImage(bytes);

    if (!sniffed && isAgentImageMediaType(declared))
      throw new ThreadError(`${input.name} isn't a valid image.`, "attachment");

    const attachment: MessageAttachment = {
      id: randomUUID(),
      name: input.name,
      mediaType:
        sniffed ?? (mediaTypePattern.test(declared) ? declared : "application/octet-stream"),
      size: bytes.length,
    };

    return this.storeAttachment(attachment, bytes);
  }

  async copyAttachments(
    copies: ReadonlyArray<{ readonly from: string; readonly to: string }>,
  ): Promise<void> {
    const directory = join(this.dataDirectory, "attachments");

    await Promise.allSettled(
      copies.map(({ from, to }) =>
        cp(join(directory, from), join(directory, to), {
          recursive: true,
          errorOnExist: true,
          force: false,
        }),
      ),
    );
  }

  private storeAttachment(
    attachment: MessageAttachment,
    bytes: Buffer,
    owner?: AttachmentOwner,
  ): Promise<MessageAttachment> {
    const directory = join(this.dataDirectory, "attachments", attachment.id);

    return runPromise(
      attempt(async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(join(directory, storedAttachmentName(attachment.name)), bytes, {
          flag: "wx",
          mode: 0o600,
        });

        await this.database.stageAttachment(attachment, owner);

        return attachment;
      }).pipe(
        Effect.tapError(() =>
          attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.ignore),
        ),
      ),
    );
  }

  async keepEmbeddedFiles(owner: AttachmentOwner, text: string): Promise<MessageImage[]> {
    const kept = await Promise.all(
      localEmbedPaths(text).map((source) =>
        runPromise(
          attempt(async (): Promise<MessageImage | null> => {
            const file = await stat(source);

            if (!file.isFile() || file.size > attachmentByteLimit) return null;
            const bytes = await readFile(source);
            const mediaType =
              sniffImage(bytes) ?? fileMedia(source)?.mediaType ?? "application/octet-stream";

            if (isAgentImageMediaType(mediaType) && !sniffImage(bytes)) return null;

            const attachment = await this.storeAttachment(
              {
                id: randomUUID(),
                name: basename(source).slice(0, 255) || "file",
                mediaType,
                size: bytes.length,
              },
              bytes,
              owner,
            );

            return { source, attachment };
          }).pipe(Effect.orElseSucceed(() => null)),
        ),
      ),
    );

    return kept.filter((embed) => embed !== null);
  }

  async attachmentContent(
    owner: AttachmentOwner,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    const attachment =
      owner.kind === "mission"
        ? await this.database.missionAttachment(owner.missionId, attachmentId)
        : await this.database.chatAttachment(owner.threadId, attachmentId);

    if (!attachment)
      throw new ThreadError(
        owner.kind === "mission"
          ? "This attachment doesn't belong to this Mission."
          : "This attachment doesn't belong to this chat.",
        "attachment",
      );

    const data = await readFile(
      join(this.dataDirectory, "attachments", attachment.id, storedAttachmentName(attachment.name)),
    );

    return { attachment, data: data.toString("base64") };
  }

  stagedMetadata(attachmentIds: ReadonlyArray<string>): Promise<MessageAttachment[]> {
    return Promise.all(
      attachmentIds.map(async (attachmentId) => {
        const attachment = await this.database.stagedAttachment(attachmentId);

        if (!attachment)
          throw new ThreadError(
            "An attachment expired or was already sent. Attach the file again.",
            "attachment",
          );

        return attachment;
      }),
    );
  }

  async stagedAttachments(
    attachmentIds: ReadonlyArray<string>,
  ): Promise<{ images: AgentImage[]; others: MessageAttachment[] }> {
    const images: AgentImage[] = [];
    const others: MessageAttachment[] = [];

    for (const attachmentId of attachmentIds) {
      const attachment = await this.database.stagedAttachment(attachmentId);

      if (!attachment)
        throw new ThreadError(
          "An attachment expired or was already sent. Attach the file again.",
          "attachment",
        );

      const mediaType = attachment.mediaType;

      if (
        isAgentImageMediaType(mediaType) &&
        Math.ceil(attachment.size / 3) * 4 <= messagesApiImageBase64Limit
      ) {
        const data = await readFile(
          join(
            this.dataDirectory,
            "attachments",
            attachment.id,
            storedAttachmentName(attachment.name),
          ),
        );

        images.push({ mediaType, base64: data.toString("base64") });
      } else others.push(attachment);
    }

    return { images, others };
  }

  async sweepAttachments(): Promise<void> {
    const directory = join(this.dataDirectory, "attachments");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const discarded = await this.database.discardUnsentAttachments(
      new Date(Date.now() - unsentAttachmentRetention),
      (await readdir(directory)).filter((entry) => isAttachmentId(entry)),
    );

    await Promise.all(
      discarded.map((id) => rm(join(directory, id), { recursive: true, force: true })),
    );
  }
}
