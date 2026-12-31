import { ReadingGuide } from "@chef/domain";
import { Option, Schema } from "effect";

export type GuideWriter = ReadingGuide["writer"];

const storageKey = "chef.guide-writer";
const StoredWriter = Schema.fromJsonString(ReadingGuide.fields.writer);

export const lastWriter = (): GuideWriter | undefined =>
  Option.getOrUndefined(Schema.decodeUnknownOption(StoredWriter)(localStorage.getItem(storageKey)));

export function rememberWriter(writer: GuideWriter): void {
  localStorage.setItem(storageKey, JSON.stringify(writer));
}
