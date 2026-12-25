import { attachmentByteLimit, attachmentCountLimit, type MessageAttachment } from "@chef/domain";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";

import { toastError } from "../ui/toast";
import { environments } from "./environments";
import { messageOf } from "./remote";

export type Attachment = {
  readonly localId: string;
  readonly name: string;
  readonly preview: string | null;
  readonly staged: MessageAttachment | null;
};

type Picked = {
  readonly name: string;
  readonly mediaType: string;
  readonly uri: string;
  readonly base64: string | null;
};

export type Attachments = {
  readonly items: ReadonlyArray<Attachment>;
  readonly uploading: boolean;
  readonly ids: ReadonlyArray<string>;
  readonly pickPhotos: () => Promise<void>;
  readonly pickFiles: () => Promise<void>;
  readonly remove: (localId: string) => void;
  readonly clear: () => void;
};

async function readBase64(picked: Picked): Promise<string> {
  if (picked.base64) return picked.base64;

  if (process.env.EXPO_OS !== "web") return new File(picked.uri).base64();
  const bytes = new Uint8Array(await (await fetch(picked.uri)).arrayBuffer());

  return bytes.toBase64();
}

export function useAttachments(key: string | null | undefined): Attachments {
  const [items, setItems] = useState<ReadonlyArray<Attachment>>([]);

  const add = async (picked: ReadonlyArray<Picked>) => {
    if (!key) return;
    const room = attachmentCountLimit - items.length;

    if (picked.length > room) toastError(`A message takes up to ${attachmentCountLimit} files.`);

    for (const file of picked.slice(0, Math.max(0, room))) {
      const localId = `${Date.now()}-${Math.random()}`;

      setItems((current) => [
        ...current,
        {
          localId,
          name: file.name,
          preview: file.mediaType.startsWith("image/") ? file.uri : null,
          staged: null,
        },
      ]);

      try {
        const data = await readBase64(file);

        if (data.length * 0.75 > attachmentByteLimit)
          throw new Error(`${file.name} is over the 20 MB limit.`);

        const { attachment } = await environments.call(
          key,
          { type: "stage-attachment", name: file.name, mediaType: file.mediaType, data },
          "attachment-staged",
          120_000,
        );

        setItems((current) =>
          current.map((item) =>
            item.localId === localId ? { ...item, staged: attachment } : item,
          ),
        );
      } catch (cause) {
        toastError(messageOf(cause));
        setItems((current) => current.filter((item) => item.localId !== localId));
      }
    }
  };

  return {
    items,
    uploading: items.some((item) => item.staged === null),
    ids: items.flatMap((item) => (item.staged ? [item.staged.id] : [])),
    pickPhotos: async () => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        base64: true,
        quality: 0.85,
      });

      if (result.canceled) return;

      await add(
        result.assets.map((asset, index) => ({
          name: asset.fileName ?? `photo-${index + 1}.jpg`,
          mediaType: asset.mimeType ?? "image/jpeg",
          uri: asset.uri,
          base64: asset.base64 ?? null,
        })),
      );
    },
    pickFiles: async () => {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true });

      if (result.canceled) return;

      await add(
        result.assets.map((asset) => ({
          name: asset.name,
          mediaType: asset.mimeType ?? "application/octet-stream",
          uri: asset.uri,
          base64: null,
        })),
      );
    },
    remove: (localId) => setItems((current) => current.filter((item) => item.localId !== localId)),
    clear: () => setItems([]),
  };
}
