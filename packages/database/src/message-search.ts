import { messageAuthor, MessageMatch, type MessageMatchPart, ThreadEvent } from "@chef/domain";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";

export const messageMatchLimit = 20;

const backlogWindow = 500;

const excerptTokens = 16;

const leadLimit = 60;

const partLimit = 200;

const matchStart = "\u0002";

const matchEnd = "\u0003";

const decodeEvent = Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent));

const decodeMatches = Schema.decodeUnknownSync(Schema.Array(MessageMatch));

export const createMessageIndex = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [created] =
    yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'message_texts'`;

  if (created) return;

  yield* sql`CREATE TABLE message_texts (
    id INTEGER PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT NOT NULL,
    text TEXT NOT NULL,
    UNIQUE (thread_id, message_id)
  )`;

  yield* sql`CREATE VIRTUAL TABLE message_search USING fts5(
    text, content = 'message_texts', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
  )`;

  yield* sql`CREATE TRIGGER message_texts_added AFTER INSERT ON message_texts BEGIN
    INSERT INTO message_search (rowid, text) VALUES (new.id, new.text);
  END`;

  yield* sql`CREATE TRIGGER message_texts_removed AFTER DELETE ON message_texts BEGIN
    INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', old.id, old.text);
  END`;

  yield* sql`CREATE TABLE message_backlog (
    thread_id TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL
  )`;

  yield* sql`INSERT INTO message_backlog (thread_id, sequence) SELECT id, 0 FROM threads`;
});

const shownRun = (threadId: string, runId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [run] = yield* sql`SELECT 1 FROM thread_runs WHERE id = ${runId}
      AND (parent_run_id IS NULL OR EXISTS (
        SELECT 1 FROM thread_events
        WHERE thread_id = ${threadId} AND run_id = ${runId}
          AND +json_extract(event, '$.type') = 'run-started'
          AND json_extract(event, '$.kind') = 'reply'))`;

    return run !== undefined;
  });

const indexMessage = (threadId: string, messageId: string, through: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [row] = yield* sql<{ sequence: number; event: string }>`SELECT sequence, event
      FROM thread_events
      WHERE thread_id = ${threadId} AND sequence <= ${through}
        AND instr(event, ${messageId}) > 0
        AND +json_extract(event, '$.type') = 'message-start'
        AND json_extract(event, '$.messageId') = ${messageId}
      ORDER BY sequence DESC LIMIT 1`;

    if (!row) return;
    const start = decodeEvent(row.event);

    if (start.type !== "message-start") return;
    const author = messageAuthor(start);

    if (start.role === "user" && (author.type !== "person" || start.context?.reaction)) return;
    if (!(yield* shownRun(threadId, start.runId))) return;

    const deltas = yield* sql<{ text: string }>`SELECT json_extract(event, '$.text') AS text
      FROM thread_events
      WHERE thread_id = ${threadId} AND sequence BETWEEN ${row.sequence} AND ${through}
        AND instr(event, ${messageId}) > 0
        AND +json_extract(event, '$.type') = 'message-delta'
        AND json_extract(event, '$.messageId') = ${messageId}
      ORDER BY sequence`;

    const text = deltas.map((delta) => delta.text).join("");

    if (!text.trim()) return;

    yield* sql`INSERT OR IGNORE INTO message_texts
        (thread_id, run_id, message_id, author, created_at, text)
      SELECT id, ${start.runId}, ${messageId}, ${JSON.stringify(author)}, ${start.createdAt}, ${text}
      FROM threads WHERE id = ${threadId}`;
  });

export const indexThreadEvent = (threadId: string, event: ThreadEvent) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    if (event.type === "message-end")
      yield* indexMessage(threadId, event.messageId, event.sequence);

    if (event.type === "run-status" && event.status === "interrupted") {
      const [open] = yield* sql<{ messageId: string }>`SELECT
          json_extract(event, '$.messageId') AS messageId
        FROM thread_events
        WHERE thread_id = ${threadId} AND run_id = ${event.runId}
          AND +json_extract(event, '$.type') = 'message-start'
        ORDER BY sequence DESC LIMIT 1`;

      if (open) yield* indexMessage(threadId, open.messageId, event.sequence);
    }

    if (event.type === "thread-rewound")
      yield* sql`DELETE FROM message_texts
        WHERE thread_id = ${threadId} AND run_id IN ${sql.in(event.runIds)}`;
  });

export const indexBacklog = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const [waiting] = yield* sql<{
        threadId: string;
        sequence: number;
      }>`SELECT thread_id AS threadId, sequence FROM message_backlog LIMIT 1`;

      if (!waiting) return false;
      const { threadId } = waiting;
      const end = waiting.sequence + backlogWindow;
      const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
        WHERE thread_id = ${threadId} AND sequence > ${waiting.sequence} AND sequence <= ${end}
          AND +json_extract(event, '$.type') IN ('message-end', 'run-status', 'thread-rewound')
        ORDER BY sequence`;

      for (const { event } of rows) yield* indexThreadEvent(threadId, decodeEvent(event));

      const [later] = yield* sql`SELECT 1 FROM thread_events
        WHERE thread_id = ${threadId} AND sequence > ${end} LIMIT 1`;

      if (later)
        yield* sql`UPDATE message_backlog SET sequence = ${end} WHERE thread_id = ${threadId}`;
      else yield* sql`DELETE FROM message_backlog WHERE thread_id = ${threadId}`;

      return true;
    }),
  );
});

function matchExpression(query: string): string | null {
  const words = query
    .replaceAll("\0", " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}\p{Co}]/u.test(word))
    .map((word) => `"${word.replaceAll('"', '""')}"`);

  return words.length > 0 ? `${words.join(" ")}*` : null;
}

const firstCharacters = (text: string, limit: number) => {
  const characters = Array.from(text);

  return characters.length > limit ? `${characters.slice(0, limit).join("")}…` : text;
};

const lastCharacters = (text: string, limit: number) => {
  const characters = Array.from(text);

  return characters.length > limit ? `…${characters.slice(-limit).join("")}` : text;
};

function excerptParts(snippet: string): ReadonlyArray<MessageMatchPart> {
  const [lead = "", ...marked] = snippet.replace(/\s+/g, " ").trimStart().split(matchStart);

  return [
    { text: lastCharacters(lead, leadLimit), match: false },
    ...marked.flatMap((part) => {
      const [match = "", rest = ""] = part.split(matchEnd);

      return [
        { text: firstCharacters(match, partLimit), match: true },
        { text: firstCharacters(rest, partLimit), match: false },
      ];
    }),
  ].filter((part) => part.text !== "");
}

export const searchMessages = (query: string, missionsOnly: boolean) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [backlog] = yield* sql`SELECT 1 FROM message_backlog LIMIT 1`;
    const indexing = backlog !== undefined;
    const expression = matchExpression(query);

    if (expression === null) return { messages: [], indexing };

    const found = yield* sql<{
      id: number;
      messageId: string;
      author: string;
      createdAt: string;
      score: number;
      missionId: string | null;
      botId: string | null;
      name: string;
      projectName: string | null;
      archived: number;
    }>`SELECT texts.id, texts.message_id AS messageId, texts.author, texts.created_at AS createdAt,
        bm25(message_search) AS score, missions.id AS missionId, bots.id AS botId,
        COALESCE(missions.name, bots.name) AS name, projects.name AS projectName,
        missions.archived_at IS NOT NULL AS archived
      FROM message_search
        JOIN message_texts texts ON texts.id = message_search.rowid
        JOIN threads ON threads.id = texts.thread_id
        LEFT JOIN missions ON missions.id = threads.mission_id AND missions.id = threads.id
        LEFT JOIN projects ON projects.id = missions.project_id
        LEFT JOIN bots ON bots.id = threads.bot_id AND threads.mission_id IS NULL
          AND bots.archived_at IS NULL
      WHERE message_search MATCH ${expression}
        AND (missions.id IS NOT NULL OR (bots.id IS NOT NULL AND ${missionsOnly ? 0 : 1}))
      ORDER BY score, texts.created_at DESC LIMIT ${messageMatchLimit}`;

    if (found.length === 0) return { messages: [], indexing };

    const snippets = yield* sql<{ id: number; snippet: string }>`SELECT rowid AS id,
        snippet(message_search, 0, ${matchStart}, ${matchEnd}, '…', ${excerptTokens}) AS snippet
      FROM message_search
      WHERE message_search MATCH ${expression} AND rowid IN ${sql.in(found.map(({ id }) => id))}`;

    const excerpts = new Map(snippets.map(({ id, snippet }) => [id, excerptParts(snippet)]));

    return {
      messages: decodeMatches(
        found.map(({ id, author, archived, ...match }) => ({
          ...match,
          author: JSON.parse(author),
          archived: archived === 1,
          excerpt: excerpts.get(id) ?? [],
        })),
      ),
      indexing,
    };
  });
