import { Option, Schema } from "effect";
import { useCallback, useEffect, useState } from "react";

const CustomWallpaper = Schema.Struct({
  kind: Schema.Literal("photo", "gif"),
  file: Schema.instanceOf(Blob),
});

export type WallpaperKind = (typeof CustomWallpaper.Type)["kind"];

export type Wallpaper = typeof CustomWallpaper.Type | null;

export const wallpaperTypes: Record<WallpaperKind, ReadonlyArray<string>> = {
  photo: ["image/png", "image/jpeg", "image/webp", "image/avif"],
  gif: ["image/gif"],
};

const byteLimit = 20 * 1024 * 1024;
const databaseName = "chef-home";
const storeName = "wallpaper";
const key = "current";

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

async function readWallpaper(): Promise<Wallpaper> {
  const stored: unknown = await request((await store("readonly")).get(key));

  return Option.getOrNull(Schema.decodeUnknownOption(CustomWallpaper)(stored));
}

async function writeWallpaper(wallpaper: Wallpaper): Promise<void> {
  const objects = await store("readwrite");

  if (wallpaper) await request(objects.put(wallpaper, key));
  else await request(objects.delete(key));
}

export class WallpaperError extends Error {}

export function useWallpaper() {
  const [wallpaper, setWallpaper] = useState<Wallpaper | undefined>(undefined);

  useEffect(() => {
    let current = true;

    readWallpaper().then(
      (stored) => current && setWallpaper(stored),
      () => current && setWallpaper(null),
    );

    return () => {
      current = false;
    };
  }, []);

  const choose = useCallback(async (kind: WallpaperKind, file: File) => {
    if (!wallpaperTypes[kind].includes(file.type))
      throw new WallpaperError(
        kind === "gif" ? "Choose a GIF file." : "Choose a PNG, JPEG, WebP, or AVIF image.",
      );

    if (file.size > byteLimit) throw new WallpaperError("Choose a file of 20 MB or less.");
    const next = { kind, file };
    await writeWallpaper(next);
    setWallpaper(next);
  }, []);

  const reset = useCallback(async () => {
    await writeWallpaper(null);
    setWallpaper(null);
  }, []);

  return { wallpaper, choose, reset };
}
