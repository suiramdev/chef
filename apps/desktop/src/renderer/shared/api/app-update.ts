import { Schema } from "effect";

const shared = { currentVersion: Schema.String, error: Schema.NullOr(Schema.String) };

export const AppUpdate = Schema.Union([
  Schema.Struct({ ...shared, status: Schema.Literals(["disabled", "idle", "checking"]) }),
  Schema.Struct({
    ...shared,
    status: Schema.Literal("available"),
    version: Schema.String,
    manual: Schema.Boolean,
    url: Schema.String,
  }),
  Schema.Struct({
    ...shared,
    status: Schema.Literal("downloading"),
    version: Schema.String,
    percent: Schema.Number,
  }),
  Schema.Struct({ ...shared, status: Schema.Literal("ready"), version: Schema.String }),
]);

export type AppUpdate = typeof AppUpdate.Type;

export const UpdatedRelease = Schema.Struct({
  version: Schema.String,
  url: Schema.String,
  thumbnail: Schema.String,
  alt: Schema.String,
});

export type UpdatedRelease = typeof UpdatedRelease.Type;

export const decodeAppUpdate = Schema.decodeUnknownSync(AppUpdate);
export const decodeUpdatedRelease = Schema.decodeUnknownSync(Schema.NullOr(UpdatedRelease));
