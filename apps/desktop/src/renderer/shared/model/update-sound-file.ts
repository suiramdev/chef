import { Option, Schema } from "effect";
import { useCallback, useEffect, useState } from "react";

const UpdateSoundFile = Schema.Struct({
  name: Schema.String,
  file: Schema.instanceOf(Blob),
});

export type UpdateSoundFile = typeof UpdateSoundFile.Type;

export const updateSoundTypes = [
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
  "audio/webm",
] as const;

const byteLimit = 5 * 1024 * 1024;
const secondsLimit = 10;
const databaseName = "chef-sounds";
const storeName = "update";
const key = "custom";

export class UpdateSoundError extends Error {}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const open = indexedDB.open(databaseName, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(storeName);
  const database = await request(open);
  const transaction = database.transaction(storeName, mode);
  database.close();

  return transaction.objectStore(storeName);
}

export async function readUpdateSoundFile(): Promise<UpdateSoundFile | null> {
  const stored: unknown = await request((await store("readonly")).get(key));

  return Option.getOrNull(Schema.decodeUnknownOption(UpdateSoundFile)(stored));
}

async function writeUpdateSoundFile(sound: UpdateSoundFile): Promise<void> {
  await request((await store("readwrite")).put(sound, key));
}

function duration(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file);
  const audio = new Audio();

  return new Promise<number>((resolve, reject) => {
    audio.onloadedmetadata = () => resolve(audio.duration);
    audio.onerror = () => reject(new UpdateSoundError("Couldn’t read this audio file."));
    audio.preload = "metadata";
    audio.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

export async function checkUpdateSoundFile(file: File): Promise<void> {
  if (!updateSoundTypes.some((type) => type === file.type))
    throw new UpdateSoundError("Choose an MP3, WAV, OGG, M4A, AAC, FLAC, or WebM audio file.");

  if (file.size > byteLimit) throw new UpdateSoundError("Choose a file of 5 MB or less.");

  if ((await duration(file)) > secondsLimit)
    throw new UpdateSoundError(`Choose a sound of ${secondsLimit} seconds or less.`);
}

export function useUpdateSoundFile() {
  const [sound, setSound] = useState<UpdateSoundFile | null | undefined>(undefined);

  useEffect(() => {
    let current = true;

    readUpdateSoundFile().then(
      (stored) => current && setSound(stored),
      () => current && setSound(null),
    );

    return () => {
      current = false;
    };
  }, []);

  const choose = useCallback(async (file: File) => {
    await checkUpdateSoundFile(file);
    const next = { name: file.name, file };
    await writeUpdateSoundFile(next);
    setSound(next);
  }, []);

  return { sound, loading: sound === undefined, choose };
}
