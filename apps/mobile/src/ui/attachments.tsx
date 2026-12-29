import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import { useState } from "react";

import { playableUri } from "../model/playable";
import { messageOf, useRemote } from "../model/remote";
import {
  AttachmentChipsView,
  EmbeddedFileView,
  FileChipView,
  ImageChipView,
  PictureView,
  PlayerView,
  RecordingChipView,
  ResponseEmbedsView,
} from "./attachments-view";
import { toastError } from "./toast";

export { ImageViewer } from "./attachments-view";

type Where = {
  readonly environmentKey: string;
  readonly missionId: string | null;
  readonly threadId: string;
};

function useAttachmentImage(attachment: MessageAttachment, where: Where) {
  const content = useRemote(
    where.environmentKey,
    {
      type: "attachment-content",
      missionId: where.missionId,
      threadId: where.threadId,
      attachmentId: attachment.id,
    },
    "attachment-content",
    { timeoutMs: 60_000 },
  );

  return {
    uri: content.value ? `data:${attachment.mediaType};base64,${content.value.data}` : null,
    failed: content.error !== null,
  };
}

function Picture({ attachment, ...where }: Where & { readonly attachment: MessageAttachment }) {
  const { uri, failed } = useAttachmentImage(attachment, where);

  return <PictureView name={attachment.name} uri={uri} failed={failed} />;
}

function ImageChip({
  attachment,
  meta,
  ...where
}: Where & { readonly attachment: MessageAttachment; readonly meta?: string }) {
  const { uri, failed } = useAttachmentImage(attachment, where);

  return <ImageChipView name={attachment.name} meta={meta} uri={uri} failed={failed} />;
}

export function SentAttachment({
  attachment,
  inline = false,
  ...where
}: Where & { readonly attachment: MessageAttachment; readonly inline?: boolean }) {
  const meta = inline ? undefined : formatByteSize(attachment.size);

  return attachment.mediaType.startsWith("image/") ? (
    <ImageChip attachment={attachment} meta={meta} {...where} />
  ) : (
    <FileChipView name={attachment.name} meta={meta} />
  );
}

function Recording({ attachment, ...where }: Where & { readonly attachment: MessageAttachment }) {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (uri) return <PlayerView uri={uri} title={attachment.name} />;

  const open = async () => {
    setLoading(true);

    try {
      setUri(await playableUri(where.environmentKey, where.missionId, where.threadId, attachment));
    } catch (cause) {
      toastError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  };

  return (
    <RecordingChipView
      name={attachment.name}
      meta={formatByteSize(attachment.size)}
      loading={loading}
      onPlay={() => void open()}
    />
  );
}

function ResponseEmbed({
  attachment,
  ...where
}: Where & { readonly attachment: MessageAttachment }) {
  if (attachment.mediaType.startsWith("image/"))
    return <Picture attachment={attachment} {...where} />;

  if (/^(?:video|audio)\//.test(attachment.mediaType))
    return <Recording attachment={attachment} {...where} />;

  return (
    <EmbeddedFileView>
      <SentAttachment attachment={attachment} {...where} />
    </EmbeddedFileView>
  );
}

export function AttachmentChips({
  attachments,
  ...where
}: Where & { readonly attachments: ReadonlyArray<MessageAttachment> }) {
  return (
    <AttachmentChipsView>
      {attachments.map((attachment) => (
        <SentAttachment key={attachment.id} attachment={attachment} {...where} />
      ))}
    </AttachmentChipsView>
  );
}

export function ResponseEmbeds({
  images,
  ...where
}: Where & { readonly images: ReadonlyArray<MessageImage> }) {
  return (
    <ResponseEmbedsView>
      {images.map(({ attachment }) => (
        <ResponseEmbed key={attachment.id} attachment={attachment} {...where} />
      ))}
    </ResponseEmbedsView>
  );
}
