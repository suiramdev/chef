import type { MessageAttachment } from "@chef/domain";
import { File, Paths } from "expo-file-system";

import { environments } from "./environments";

export async function playableUri(
  environmentKey: string,
  missionId: string | null,
  threadId: string,
  attachment: MessageAttachment,
): Promise<string> {
  const read = async () => {
    const { data } = await environments.call(
      environmentKey,
      { type: "attachment-content", missionId, threadId, attachmentId: attachment.id },
      "attachment-content",
      120_000,
    );

    return data;
  };

  if (process.env.EXPO_OS === "web") return `data:${attachment.mediaType};base64,${await read()}`;

  const extension = /\.[a-z0-9]+$/i.exec(attachment.name)?.[0] ?? "";
  const file = new File(Paths.cache, `${attachment.id}${extension}`);

  if (!file.exists || file.size !== attachment.size)
    await file.write(await read(), { encoding: "base64" });

  return file.uri;
}
