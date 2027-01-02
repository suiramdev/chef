import { SpeechLanguage } from "@chef/domain";
import type { FoundSpeechModel, SpeechModelKind } from "@chef/protocol";
import { Schema } from "effect";

import { SpeechError } from "./errors";
import { layoutOf } from "./hugging-face-layout";
import { isHuggingFaceModel, type HuggingFaceModel } from "./hugging-face-model";

const requestMs = 20_000;
const listed = 12;
const shown = 10;
const wasmLimit = 2 * 1024 ** 3;

const Repository = Schema.Struct({
  id: Schema.String,
  sha: Schema.optional(Schema.String),
  downloads: Schema.optional(Schema.Int),
  gated: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  config: Schema.optional(
    Schema.NullOr(Schema.Struct({ model_type: Schema.optional(Schema.String) })),
  ),
  cardData: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        license: Schema.optional(Schema.Unknown),
        language: Schema.optional(Schema.Unknown),
      }),
    ),
  ),
  siblings: Schema.optional(
    Schema.Array(
      Schema.Struct({
        rfilename: Schema.String,
        size: Schema.optional(Schema.Int),
        blobId: Schema.optional(Schema.String),
        lfs: Schema.optional(Schema.NullOr(Schema.Struct({ sha256: Schema.String }))),
      }),
    ),
  ),
});

type Repository = typeof Repository.Type;

type Candidate = { readonly found: FoundSpeechModel; readonly model: HuggingFaceModel | null };

const isText = Schema.is(Schema.String);
const isLanguages = Schema.is(Schema.Array(Schema.Unknown));

const tasks: Record<SpeechModelKind, string> = {
  listening: "automatic-speech-recognition",
  speaking: "text-to-speech",
};

const converters = ["csukuangfj", "csukuangfj2"];

const named =
  /^(?:https?:\/\/(?:www\.)?huggingface\.co\/)?([\w-][\w.-]*\/[\w-][\w.-]*)(?:[/?#].*)?$/;

function languagesOf({ cardData }: Repository): ReadonlyArray<SpeechLanguage> {
  const language = cardData?.language;
  const codes = isLanguages(language) ? language : [language];

  return SpeechLanguage.literals.filter((known) => codes.includes(known));
}

function layoutFor(kind: SpeechModelKind, { id, config, siblings }: Repository) {
  return layoutOf(kind, {
    name: id,
    modelType: config?.model_type,
    files: siblings?.map(({ rfilename }) => rfilename) ?? [],
  });
}

function candidateOf(kind: SpeechModelKind, repository: Repository): Candidate {
  const [owner = "", name = ""] = repository.id.split("/");
  const id = `hf:${owner}/${name}` as const;
  const layout = layoutFor(kind, repository);
  const languages = languagesOf(repository);

  const files =
    layout.type === "unusable"
      ? []
      : (repository.siblings ?? [])
          .filter(({ rfilename }) => layout.files.includes(rfilename))
          .map(({ rfilename, size, blobId, lfs }) => ({
            name: rfilename,
            size: size ?? 0,
            ...(lfs ? { sha256: lfs.sha256 } : { gitBlob: blobId ?? "" }),
          }));

  const size = files.reduce((sum, file) => sum + file.size, 0);

  const found = (problem: string | null): Candidate => ({
    found: {
      id,
      size,
      downloads: repository.downloads ?? 0,
      license: isText(repository.cardData?.license) ? repository.cardData.license : null,
      languages,
      problem,
    },
    model: null,
  });

  if (repository.gated)
    return found("Its author asks people to request access first, so Chef can't download it.");

  if (layout.type === "unusable") return found(layout.problem);

  if (layout.engine.type === "transformers" && size > wasmLimit)
    return found("This model is too large for Chef. Run it on a speech server instead.");

  if (!repository.sha) return found("Hugging Face didn't describe this model.");

  return {
    ...found(null),
    model: {
      id,
      kind,
      revision: repository.sha,
      languages,
      voices: 1,
      files,
      engine: layout.engine,
    },
  };
}

export class HuggingFace {
  constructor(readonly address = "https://huggingface.co") {}

  async search(kind: SpeechModelKind, query: string): Promise<ReadonlyArray<FoundSpeechModel>> {
    const exact = query.trim().match(named)?.[1];
    const words = exact ? exact.slice(exact.indexOf("/") + 1) : query.trim();

    const [asked, ...lists] = await Promise.all([
      exact ? this.repository(exact) : null,
      this.list({ search: words, pipeline_tag: tasks[kind], filter: "onnx" }),
      ...converters.map((author) => this.list({ search: words, author })),
    ]);

    const names = new Set(
      lists
        .flat()
        .filter(
          (repository) =>
            !repository.gated &&
            isHuggingFaceModel(`hf:${repository.id}`) &&
            layoutFor(kind, repository).type === "runnable",
        )
        .map(({ id }) => id),
    );

    if (asked) names.delete(asked.id);

    const others = await Promise.all(
      [...names].slice(0, shown).map((name) => this.repository(name)),
    );

    const candidates = others
      .flatMap((repository) => (repository ? [candidateOf(kind, repository).found] : []))
      .filter(({ problem }) => problem === null)
      .toSorted((left, right) => right.downloads - left.downloads);

    return asked ? [candidateOf(kind, asked).found, ...candidates] : candidates;
  }

  async model(kind: SpeechModelKind, name: string): Promise<HuggingFaceModel> {
    const repository = await this.repository(name);

    if (!repository) throw new SpeechError("This model isn't on Hugging Face.");
    const { found, model } = candidateOf(kind, repository);

    if (!model) throw new SpeechError(found.problem ?? "Chef can't run this model.");

    return model;
  }

  private async repository(name: string): Promise<Repository | null> {
    const response = await this.get(`/api/models/${name}?blobs=true`);

    if ([401, 403, 404].includes(response.status)) return null;

    return Schema.decodeUnknownPromise(Repository)(await this.json(response));
  }

  private async list(filters: Record<string, string>): Promise<ReadonlyArray<Repository>> {
    const query = new URLSearchParams({ ...filters, sort: "downloads", limit: String(listed) });

    for (const field of ["siblings", "config", "gated"]) query.append("expand[]", field);

    return Schema.decodeUnknownPromise(Schema.Array(Repository))(
      await this.json(await this.get(`/api/models?${query}`)),
    );
  }

  private get(route: string): Promise<Response> {
    return fetch(`${this.address}${route}`, { signal: AbortSignal.timeout(requestMs) }).catch(
      () => {
        throw new SpeechError(
          "Couldn't reach Hugging Face. Check your connection, then try again.",
        );
      },
    );
  }

  private json(response: Response) {
    if (!response.ok)
      throw new SpeechError(
        response.status === 429
          ? "Hugging Face got too many requests. Try again in a few minutes."
          : `Hugging Face answered with an error (HTTP ${response.status}). Try again later.`,
      );

    return response.json();
  }
}
