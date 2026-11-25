import { IconFileBend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileBend";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import { Attachment, AttachmentMedia } from "@chef/ui/components/attachment";
import {
  ComposerChip,
  ComposerMention,
  type ComposerMentionData,
} from "@chef/ui/components/composer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Skeleton } from "@chef/ui/components/skeleton";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { desktop } from "../../../shared/api";
import { formatByteSize } from "../../../shared/lib/format-bytes";
import { ImageAttachment } from "../../../shared/ui/image-attachment";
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
            <li key={`${missionId}:${attachment.id}`}>
              <ImageThumbnail missionId={missionId} attachment={attachment} />
            </li>
          ))}
        </ul>
      )}
    </>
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

function ImageThumbnail({ missionId, attachment }: ThumbnailProps) {
  const [preview, setPreview] = usePreview(missionId, attachment);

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
    <ImageAttachment
      name={attachment.name}
      src={preview.src}
      size={attachment.size}
      onError={() => setPreview({ status: "error" })}
    />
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

export function ImageMention({
  missionId,
  attachment,
  mention,
}: ThumbnailProps & { mention: ComposerMentionData }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = usePreview(missionId, attachment);

  return (
    <>
      <ComposerMention
        mention={mention}
        variant="link"
        role="button"
        aria-label={`Open image ${attachment.name}`}
        className="cursor-zoom-in"
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          setOpen(true);
        }}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <ImageDialogContent title={attachment.name} description={formatByteSize(attachment.size)}>
          {preview.status === "ready" ? (
            <img
              src={preview.src}
              alt={attachment.name}
              onError={() => setPreview({ status: "error" })}
              className={fullImageClassName}
            />
          ) : preview.status === "loading" ? (
            <Skeleton className="mx-auto aspect-video w-full max-w-lg" />
          ) : (
            <p className="text-sm text-muted-foreground">The image preview is unavailable.</p>
          )}
        </ImageDialogContent>
      </Dialog>
    </>
  );
}
