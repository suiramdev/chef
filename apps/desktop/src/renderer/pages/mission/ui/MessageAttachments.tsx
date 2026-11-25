import { IconFileBend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileBend";
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { MessageAttachment as MessageAttachmentChip } from "@chef/ui/components/message-attachment";
import { Skeleton } from "@chef/ui/components/skeleton";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { desktop } from "../../../shared/api";
import { formatByteSize } from "../../../shared/lib/format-bytes";
import type { MarkdownImageRenderer } from "../../../shared/ui/markdown";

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

function loadPreview(missionId: string, attachmentId: string) {
  const cached = cachedPreview(attachmentId);

  if (cached !== undefined) return Promise.resolve(cached);

  let load = loading.get(attachmentId);

  if (!load) {
    load = desktop
      .attachmentContent(missionId, attachmentId)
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
  missionId,
  attachments,
}: {
  missionId: string;
  attachments: ReadonlyArray<MessageAttachment>;
}) {
  if (attachments.length === 0) return null;

  return (
    <ul aria-label="Attachments" className="flex max-w-full flex-wrap justify-end gap-1.5">
      {attachments.map((attachment) => (
        <li key={`${missionId}:${attachment.id}`} className="flex max-w-full">
          <SentAttachment missionId={missionId} attachment={attachment} name={attachment.name} />
        </li>
      ))}
    </ul>
  );
}

type Preview = { status: "loading" } | { status: "ready"; src: string } | { status: "error" };

type ThumbnailProps = { missionId: string; attachment: MessageAttachment };

function usePreview(missionId: string, attachment: MessageAttachment) {
  const [preview, setPreview] = useState<Preview>(() => {
    const src = cachedPreview(attachment.id);

    return src === undefined ? { status: "loading" } : { status: "ready", src };
  });

  const pending = preview.status === "loading";

  useEffect(() => {
    if (!pending) return;

    let current = true;

    void loadPreview(missionId, attachment.id).then(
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
  }, [missionId, attachment.id, pending]);

  return [preview, setPreview] as const;
}

const isImage = (attachment: MessageAttachment) => attachment.mediaType.startsWith("image/");

// SAFETY: an attachment offers a preview only when its content can be loaded: an image of this mission. Inline in the text it drops its size so the sentence stays readable.
export function SentAttachment({
  missionId,
  attachment,
  name,
  inline = false,
}: {
  missionId?: string;
  attachment: MessageAttachment | undefined;
  name: string;
  inline?: boolean;
}) {
  if (missionId && attachment && isImage(attachment))
    return <SentImage missionId={missionId} attachment={attachment} inline={inline} />;

  return (
    <MessageAttachmentChip
      name={attachment?.name ?? name}
      meta={attachment && !inline ? formatByteSize(attachment.size) : undefined}
      media={attachment && isImage(attachment) ? <IconImages1 /> : <IconFileBend />}
    />
  );
}

function SentImage({ missionId, attachment, inline }: ThumbnailProps & { inline: boolean }) {
  const [preview, setPreview] = usePreview(missionId, attachment);
  const size = formatByteSize(attachment.size);
  const meta = inline ? undefined : size;

  if (preview.status !== "ready")
    return (
      <MessageAttachmentChip
        name={attachment.name}
        meta={meta}
        pending={preview.status === "loading"}
        media={<IconImages1 />}
      />
    );

  return (
    <Dialog>
      <MessageAttachmentChip
        name={attachment.name}
        meta={meta}
        media={
          <img
            src={preview.src}
            alt=""
            decoding="async"
            draggable={false}
            onError={() => setPreview({ status: "error" })}
          />
        }
        preview={<img src={preview.src} alt="" decoding="async" draggable={false} />}
        render={
          <DialogTrigger
            render={<button type="button" aria-label={`Open image ${attachment.name}`} />}
          />
        }
      />
      <ImageDialogContent title={attachment.name} description={size}>
        <img src={preview.src} alt={attachment.name} className={fullImageClassName} />
      </ImageDialogContent>
    </Dialog>
  );
}

function imagePath(source: string) {
  try {
    return source.startsWith("file://") ? decodeURI(new URL(source).pathname) : decodeURI(source);
  } catch {
    return source;
  }
}

export function useResponseImages(
  missionId: string,
  images: ReadonlyArray<MessageImage>,
): MarkdownImageRenderer | undefined {
  const render = useCallback<MarkdownImageRenderer>(
    (source, alt) => {
      const path = imagePath(source);
      const image = images.find((item) => item.source === path);

      return image ? (
        <ResponseImage
          key={`${missionId}:${image.attachment.id}`}
          missionId={missionId}
          attachment={image.attachment}
          alt={alt}
        />
      ) : null;
    },
    [missionId, images],
  );

  return images.length > 0 ? render : undefined;
}

const fullImageClassName = "mx-auto max-h-160 max-w-full rounded-lg object-contain";

function ImageDialogContent({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <DialogContent className="sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
    </DialogContent>
  );
}

function ResponseImage({ missionId, attachment, alt }: ThumbnailProps & { alt: string }) {
  const [preview, setPreview] = usePreview(missionId, attachment);
  const label = alt || attachment.name;

  if (preview.status === "loading")
    return (
      <Skeleton
        role="img"
        aria-label={`${label} (loading)`}
        className="my-3 block aspect-video w-full max-w-lg"
      />
    );

  if (preview.status === "error")
    return <span className="text-muted-foreground">[Image unavailable: {label}]</span>;

  return (
    <Dialog>
      <DialogTrigger
        render={
          <button
            type="button"
            aria-label={`Open image ${label}`}
            className="my-3 block max-w-full cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
          />
        }
      >
        <img
          src={preview.src}
          alt={label}
          decoding="async"
          draggable={false}
          onError={() => setPreview({ status: "error" })}
          className="max-h-96 max-w-full rounded-lg border border-border object-contain"
        />
      </DialogTrigger>
      <ImageDialogContent
        title={label}
        description={`${attachment.name} · ${formatByteSize(attachment.size)}`}
      >
        <img src={preview.src} alt={label} className={fullImageClassName} />
      </ImageDialogContent>
    </Dialog>
  );
}
