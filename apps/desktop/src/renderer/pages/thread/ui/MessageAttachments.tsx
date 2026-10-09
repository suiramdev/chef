import { IconFileBend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileBend";
import type { MessageAttachment } from "@chef/domain";
import { Attachment, AttachmentMedia, AttachmentTrigger } from "@chef/ui/components/attachment";
import { ComposerChip } from "@chef/ui/components/composer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Skeleton } from "@chef/ui/components/skeleton";
import { useEffect, useState } from "react";

import { desktop } from "../../../shared/api";
import { formatByteSize } from "../../../shared/lib/format-bytes";

const previews = new Map<string, string>();
const maxCachedPreviews = 32;
const loading = new Map<string, Promise<string>>();

function cachedPreview(attachmentId: string) {
  const src = previews.get(attachmentId);

  if (src !== undefined) {
    previews.delete(attachmentId);
    previews.set(attachmentId, src);
  }

  return src;
}

function loadPreview(threadId: string, attachmentId: string) {
  const cached = cachedPreview(attachmentId);

  if (cached !== undefined) return Promise.resolve(cached);

  let load = loading.get(attachmentId);

  if (!load) {
    load = desktop
      .attachmentContent(threadId, attachmentId)
      .then(({ attachment, data }) => {
        const src = `data:${attachment.mediaType};base64,${data}`;

        previews.set(attachmentId, src);

        if (previews.size > maxCachedPreviews) previews.delete(previews.keys().next().value!);

        return src;
      })
      .finally(() => loading.delete(attachmentId));

    loading.set(attachmentId, load);
  }

  return load;
}

export function MessageAttachments({
  threadId,
  attachments,
}: {
  threadId: string;
  attachments: ReadonlyArray<MessageAttachment>;
}) {
  const images: MessageAttachment[] = [];
  const files: MessageAttachment[] = [];

  for (const attachment of attachments)
    (attachment.mediaType.startsWith("image/") ? images : files).push(attachment);

  return (
    <>
      {files.length > 0 && (
        <ul aria-label="Attached files" className="flex flex-wrap justify-end gap-1.5">
          {files.map((attachment) => (
            <li key={attachment.id}>
              <ComposerChip
                icon={<IconFileBend aria-hidden="true" />}
                description={attachment.mediaType}
              >
                {attachment.name}{" "}
                <span className="text-muted-foreground">{formatByteSize(attachment.size)}</span>
              </ComposerChip>
            </li>
          ))}
        </ul>
      )}
      {images.length > 0 && (
        <ul aria-label="Attached images" className="flex max-w-72 flex-wrap justify-end gap-1.5">
          {images.map((attachment) => (
            <li key={`${threadId}:${attachment.id}`}>
              <ImageThumbnail threadId={threadId} attachment={attachment} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type Preview = { status: "loading" } | { status: "ready"; src: string } | { status: "error" };

type ThumbnailProps = { threadId: string; attachment: MessageAttachment };

function ImageThumbnail({ threadId, attachment }: ThumbnailProps) {
  const [preview, setPreview] = useState<Preview>(() => {
    const src = cachedPreview(attachment.id);

    return src === undefined ? { status: "loading" } : { status: "ready", src };
  });

  const pending = preview.status === "loading";

  useEffect(() => {
    if (!pending) return;

    let current = true;

    void loadPreview(threadId, attachment.id).then(
      (src) => {
        if (current) setPreview({ status: "ready", src });
      },
      () => {
        if (current) setPreview({ status: "error" });
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, attachment.id, pending]);

  if (preview.status === "loading")
    return (
      <Attachment
        role="img"
        aria-label={`${attachment.name} (loading)`}
        state="processing"
        size="xs"
        orientation="vertical"
        className="w-16"
      >
        <AttachmentMedia variant="image">
          <Skeleton className="size-full" />
        </AttachmentMedia>
      </Attachment>
    );

  if (preview.status === "error")
    return (
      <Attachment
        role="img"
        aria-label={`${attachment.name} (preview unavailable)`}
        state="error"
        size="xs"
        orientation="vertical"
        className="w-16"
      >
        <AttachmentMedia>
          <IconFileBend aria-hidden="true" />
        </AttachmentMedia>
      </Attachment>
    );

  return (
    <Dialog>
      <Attachment size="xs" orientation="vertical" className="w-16">
        <AttachmentMedia variant="image">
          <img
            src={preview.src}
            alt=""
            decoding="async"
            onError={() => setPreview({ status: "error" })}
          />
        </AttachmentMedia>
        <DialogTrigger
          render={<AttachmentTrigger aria-label={`Open image ${attachment.name}`} />}
        />
      </Attachment>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{attachment.name}</DialogTitle>
          <DialogDescription>{formatByteSize(attachment.size)}</DialogDescription>
        </DialogHeader>
        <img
          src={preview.src}
          alt={attachment.name}
          className="max-h-96 w-full rounded-lg object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}
