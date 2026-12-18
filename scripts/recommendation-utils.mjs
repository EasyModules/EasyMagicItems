const RECOMMENDATION_EXCLUDED_IDENTIFIERS = new Set([
  "potion-of-poison"
]);

function normalizedIdentifier(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function parseScrollLevel(item) {
  const identifier = normalizedIdentifier(item?.identifier ?? item?.system?.identifier);
  const identifierMatch = identifier.match(/(?:^|-)spell-scroll-(cantrip|[1-9])(?:st|nd|rd|th)?(?:-|$)/);
  const nameMatch = String(item?.name ?? "").match(/(?:level|,)?\s*(cantrip|[1-9](?:st|nd|rd|th)?)/i);
  const value = identifierMatch?.[1] ?? nameMatch?.[1];
  if (!value) return null;
  return String(value).toLowerCase() === "cantrip" ? 0 : Number.parseInt(value, 10);
}

export function isExcludedFromRecommendations(item) {
  return RECOMMENDATION_EXCLUDED_IDENTIFIERS.has(normalizedIdentifier(item?.identifier));
}

export function preferCanonicalSources(items, sourceIds = []) {
  const sources = new Set(sourceIds ?? []);
  const preferred = new Map();
  for (const item of items ?? []) {
    if (sources.size && !sources.has(item.packId)) continue;
    const key = item.normalizedName || item.uuid;
    const current = preferred.get(key);
    if (!current || Number(item.sourcePriority ?? 0) > Number(current.sourcePriority ?? 0)) {
      preferred.set(key, item);
    }
  }
  return [...preferred.values()];
}

export function maxSpellLevelForProgression(level, progression, spellcastingConfig = {}) {
  const classLevel = Math.max(0, Number(level) || 0);
  const progressionKey = String(progression ?? "");
  if (!classLevel || !progressionKey || progressionKey === "none") return progressionKey === "none" ? null : 0;

  const method = Object.values(spellcastingConfig).find(candidate => candidate?.progression?.[progressionKey]);
  const descriptor = method?.progression?.[progressionKey];
  const table = method?.table;
  if (!descriptor || !table) return null;

  const divisor = Math.max(1, Number(descriptor.divisor) || 1);
  const effectiveLevel = descriptor.roundUp ? Math.ceil(classLevel / divisor) : Math.floor(classLevel / divisor);
  if (effectiveLevel < 1) return 0;

  if (Array.isArray(table)) {
    const slots = table[Math.min(effectiveLevel, table.length) - 1];
    if (!Array.isArray(slots)) return null;
    for (let index = slots.length - 1; index >= 0; index -= 1) {
      if (Number(slots[index]) > 0) return index + 1;
    }
    return 0;
  }

  if (typeof table === "object") {
    let result = 0;
    const thresholds = Object.entries(table)
      .map(([minimum, row]) => [Number(minimum), row])
      .filter(([minimum]) => Number.isFinite(minimum) && minimum <= effectiveLevel)
      .sort((a, b) => a[0] - b[0]);
    for (const [, row] of thresholds) result = Math.max(result, Number(row?.level) || 0);
    return result;
  }

  return null;
}
