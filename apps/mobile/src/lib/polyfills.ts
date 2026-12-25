import * as Crypto from "expo-crypto";

import { toReversed, toSorted } from "./array-polyfills";

const { randomUUID, getRandomValues } = Crypto;

if (!Reflect.has(globalThis, "crypto"))
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: {} });

for (const [name, value] of Object.entries({ randomUUID, getRandomValues }))
  if (!Reflect.has(globalThis.crypto, name))
    Object.defineProperty(globalThis.crypto, name, { configurable: true, value });

for (const [name, value] of Object.entries({ toSorted, toReversed }))
  if (!Reflect.has(Array.prototype, name))
    Object.defineProperty(Array.prototype, name, { configurable: true, writable: true, value });
