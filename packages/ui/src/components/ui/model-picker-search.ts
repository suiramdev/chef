interface ModelPickerSearchable {
  name: string
  description?: string
  providerId: string
  providerName: string
  favorite: boolean
}

const FAVORITE_SCORE_BOOST = 24

function normalizeSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .trim()
    .replace(/\s+/gu, " ")
}

function isSubsequence(value: string, query: string) {
  let index = 0
  for (const char of value) {
    if (char === query[index]) index += 1
    if (index === query.length) return true
  }
  return false
}

function scoreField(field: string, token: string, base: number): number | null {
  if (field === token) return base
  if (field.startsWith(token)) return base + 2
  const boundary = field.split(/[\s\-_./]+/u).some((part) => part.startsWith(token))
  if (boundary) return base + 4
  if (field.includes(token)) return base + 6
  if (token.length >= 3 && isSubsequence(field, token)) return base + 100
  return null
}

function scoreModelPickerSearch(
  model: ModelPickerSearchable,
  query: string
): number | null {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean)
  if (tokens.length === 0) return 0
  const fields = [
    model.name,
    model.description ?? "",
    model.providerId,
    model.providerName,
    [model.name, model.description, model.providerId, model.providerName]
      .filter(Boolean)
      .join(" "),
  ].map(normalizeSearchText)
  let score = 0
  for (const token of tokens) {
    let best: number | null = null
    fields.forEach((field, index) => {
      if (field.length === 0) return
      const fieldScore = scoreField(field, token, index * 10)
      if (fieldScore !== null && (best === null || fieldScore < best))
        best = fieldScore
    })
    if (best === null) return null
    score += best
  }
  return model.favorite ? score - FAVORITE_SCORE_BOOST : score
}

export { scoreModelPickerSearch }
export type { ModelPickerSearchable }
