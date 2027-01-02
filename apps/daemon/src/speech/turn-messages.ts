import { Schema } from "effect";

export const TurnThreadData = Schema.Struct({ model: Schema.String, runtime: Schema.String });

export const TurnThreadRequest = Schema.Struct({
  id: Schema.Int,
  speech: Schema.instanceOf(Float32Array),
});

export const TurnThreadReply = Schema.Struct({
  id: Schema.Int,
  chance: Schema.NullOr(Schema.Number),
});

export type TurnThreadReply = typeof TurnThreadReply.Type;
