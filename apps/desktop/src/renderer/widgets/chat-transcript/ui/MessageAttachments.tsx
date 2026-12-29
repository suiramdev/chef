import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";

import { desktop } from "../../../shared/api";
import type { MarkdownImageRenderer } from "../../../shared/ui/markdown";
import {
  MessageAttachmentItemView,
  MessageAttachmentsView,
  ResponseFileView,
  ResponseImageView,
  ResponsePlayerView,
  SentFileView,
  SentImageView,
} from "./MessageAttachmentsView";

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

function loadPreview(missionId: string | null, threadId: string | undefined, attachmentId: string) {
  const cached = cachedPreview(attachmentId);

  if (cached !== undefined) return Promise.resolve(cached);

  let load = loading.get(attachmentId);

  if (!load) {
    load = desktop
      .attachmentContent(missionId, attachmentId, threadId)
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
  threadId,
  attachments,
}: {
  missionId: string | null;
  threadId?: string;
  attachments: ReadonlyArray<MessageAttachment>;
}) {
  if (attachments.length === 0) return null;

  return (
    <MessageAttachmentsView>
      {attachments.map((attachment) => (
        <MessageAttachmentItemView key={attachment.id}>
          <SentAttachment
            missionId={missionId}
            threadId={threadId}
            attachment={attachment}
            name={attachment.name}
          />
        </MessageAttachmentItemView>
      ))}
    </MessageAttachmentsView>
  );
}

type Preview = { status: "loading" } | { status: "ready"; src: string } | { status: "error" };

type ThumbnailProps = {
  missionId: string | null;
  threadId: string | undefined;
  attachment: MessageAttachment;
};

function usePreview({ missionId, threadId, attachment }: ThumbnailProps) {
  const [preview, setPreview] = useState<Preview>(() => {
    const src = cachedPreview(attachment.id);

    return src === undefined ? { status: "loading" } : { status: "ready", src };
  });

  const pending = preview.status === "loading";

  useEffect(() => {
    if (!pending) return;

    let current = true;

    void loadPreview(missionId, threadId, attachment.id).then(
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
  }, [missionId, threadId, attachment.id, pending]);

  return [preview, setPreview] as const;
}

const isImage = (attachment: MessageAttachment) => attachment.mediaType.startsWith("image/");

export function SentAttachment({
  missionId,
  threadId,
  attachment,
  name,
  inline = false,
}: {
  missionId?: string | null;
  threadId?: string;
  attachment: MessageAttachment | undefined;
  name: string;
  inline?: boolean;
}) {
  if (missionId !== undefined && attachment && isImage(attachment))
    return (
      <SentImage
        missionId={missionId}
        threadId={threadId}
        attachment={attachment}
        inline={inline}
      />
    );

  return (
    <SentFileView
      name={attachment?.name ?? name}
      size={attachment && !inline ? formatByteSize(attachment.size) : undefined}
      image={attachment && isImage(attachment)}
    />
  );
}

function SentImage({ inline, ...thumbnail }: ThumbnailProps & { inline: boolean }) {
  const { attachment } = thumbnail;
  const [preview, setPreview] = usePreview(thumbnail);

  return (
    <SentImageView
      name={attachment.name}
      size={formatByteSize(attachment.size)}
      src={preview.status === "ready" ? preview.src : undefined}
      pending={preview.status === "loading"}
      inline={inline}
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

export function useResponseEmbeds(
  missionId: string | null,
  threadId: string | undefined,
  images: ReadonlyArray<MessageImage>,
): MarkdownImageRenderer | undefined {
  const render = useCallback<MarkdownImageRenderer>(
    (source, alt) => {
      const path = imagePath(source);
      const image = images.find((item) => item.source === path);

      return image ? (
        <ResponseEmbed
          key={image.attachment.id}
          missionId={missionId}
          threadId={threadId}
          attachment={image.attachment}
          alt={alt}
        />
      ) : null;
    },
    [missionId, threadId, images],
  );

  return images.length > 0 ? render : undefined;
}

function ResponseEmbed({ alt, ...file }: ThumbnailProps & { alt: string }) {
  const { mediaType } = file.attachment;

  if (mediaType.startsWith("image/")) return <ResponseImage {...file} alt={alt} />;
  if (mediaType.startsWith("video/")) return <ResponsePlayer {...file} alt={alt} kind="video" />;
  if (mediaType.startsWith("audio/")) return <ResponsePlayer {...file} alt={alt} kind="audio" />;

  return <ResponseFile {...file} />;
}

async function fileUrl({ missionId, threadId, attachment }: ThumbnailProps) {
  const { data } = await desktop.attachmentContent(missionId, attachment.id, threadId);
  const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));

  return URL.createObjectURL(new Blob([bytes], { type: attachment.mediaType }));
}

function ResponsePlayer({
  alt,
  kind,
  missionId,
  threadId,
  attachment,
}: ThumbnailProps & { alt: string; kind: "video" | "audio" }) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const label = alt || attachment.name;

  useEffect(() => {
    let current = true;
    let created: string | undefined;

    void fileUrl({ missionId, threadId, attachment }).then(
      (loaded) => {
        if (!current) return URL.revokeObjectURL(loaded);

        created = loaded;
        setUrl(loaded);
      },
      () => {
        if (current) setFailed(true);
      },
    );

    return () => {
      current = false;

      if (created !== undefined) URL.revokeObjectURL(created);
    };
  }, [missionId, threadId, attachment]);

  if (failed)
    return <ResponseFile missionId={missionId} threadId={threadId} attachment={attachment} />;

  return <ResponsePlayerView kind={kind} label={label} url={url} onError={() => setFailed(true)} />;
}

function ResponseFile(file: ThumbnailProps) {
  const { attachment } = file;
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");

  const save = async () => {
    setStatus("loading");

    try {
      const url = await fileUrl(file);
      const link = document.createElement("a");

      link.href = url;
      link.download = attachment.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  };

  return (
    <ResponseFileView
      name={attachment.name}
      size={formatByteSize(attachment.size)}
      status={status}
      onSave={() => void save()}
    />
  );
}

function ResponseImage({ alt, ...thumbnail }: ThumbnailProps & { alt: string }) {
  const { attachment } = thumbnail;
  const [preview, setPreview] = usePreview(thumbnail);

  return (
    <ResponseImageView
      state={preview.status}
      label={alt || attachment.name}
      name={attachment.name}
      size={formatByteSize(attachment.size)}
      src={preview.status === "ready" ? preview.src : undefined}
      onError={() => setPreview({ status: "error" })}
    />
  );
}
