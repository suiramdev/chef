/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Redactor } from "../src/shared/redaction";

const streamed = (redactor: Redactor, chunks: ReadonlyArray<Buffer>) => {
  const written: Buffer[] = [];
  const stream = redactor.stream((data) => written.push(data));

  for (const chunk of chunks) stream.write(chunk);
  stream.end();

  return Buffer.concat(written).toString("utf8");
};

test("a value is hidden wherever the output is split, next to repeats, prefixes and accents", () => {
  const redactor = new Redactor([
    { name: "SHORT", value: "abab" },
    { name: "LONG", value: "ababcdé" },
  ]);

  const output = Buffer.from("é aababab|ababcdé|aba|abab", "utf8");
  const hidden = "é a[hidden: SHORT]ab|[hidden: LONG]|aba|[hidden: SHORT]";

  expect(redactor.text(output.toString("utf8"))).toBe(hidden);
  expect(streamed(redactor, [output])).toBe(hidden);
  expect(
    streamed(
      redactor,
      [...output].map((byte) => Buffer.from([byte])),
    ),
  ).toBe(hidden);

  for (let at = 1; at < output.length; at += 1)
    expect(streamed(redactor, [output.subarray(0, at), output.subarray(at)])).toBe(hidden);
});

test("a value is hidden in the encodings tools print, inside any other text", () => {
  const value = 'p@ss "word"/+é';
  const redactor = new Redactor([{ name: "PASSWORD", value }]);

  for (const user of ["", "a", "ab", "abc"]) {
    const encoded = Buffer.from(`${user}${value}:tail`).toString("base64");

    expect(redactor.text(encoded)).toContain("[hidden: PASSWORD]");
  }

  expect(redactor.text(`q=${encodeURIComponent(value)}`)).toBe("q=[hidden: PASSWORD]");
  expect(redactor.text(JSON.stringify({ value }))).toBe('{"value":"[hidden: PASSWORD]"}');
  expect(redactor.text(Buffer.from(value).toString("hex"))).toBe("[hidden: PASSWORD]");
  expect(redactor.json({ rows: [{ value, count: 2 }], none: null })).toEqual({
    rows: [{ value: "[hidden: PASSWORD]", count: 2 }],
    none: null,
  });
});
