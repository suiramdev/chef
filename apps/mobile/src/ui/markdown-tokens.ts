import { Schema } from "effect";
import type { Token } from "marked";

const Leaf = Schema.Struct({ text: Schema.String });
const isLeaf = Schema.is(Leaf);
export const leafText = (token: Token): string => (isLeaf(token) ? token.text : token.raw);
const Parent = Schema.Struct({ tokens: Schema.Array(Schema.Unknown) });
const isParent = Schema.is(Parent);

// SAFETY: marked fills `tokens` with its own Token objects, and the guard proves the array is there.
export const childTokens = (token: Token): ReadonlyArray<Token> | null =>
  isParent(token) ? (token.tokens as ReadonlyArray<Token>) : null;
