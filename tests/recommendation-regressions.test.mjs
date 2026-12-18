import assert from "node:assert/strict";
import test from "node:test";

import {
  isExcludedFromRecommendations,
  maxSpellLevelForProgression,
  parseScrollLevel,
  preferCanonicalSources
} from "../scripts/recommendation-utils.mjs";

const spellcasting = {
  spell: {
    table: [[2], [3], [4, 2], [4, 3], [4, 3, 2]],
    progression: {
      full: { divisor: 1 },
      half: { divisor: 2, roundUp: true },
      legacyHalf: { divisor: 2, roundUp: false },
      third: { divisor: 3 }
    }
  },
  pact: {
    table: { 1: { level: 1 }, 3: { level: 2 }, 5: { level: 3 } },
    progression: { pact: { divisor: 1 } }
  }
};

test("recommended scroll ceiling follows each class progression", () => {
  assert.equal(maxSpellLevelForProgression(2, "full", spellcasting), 1);
  assert.equal(maxSpellLevelForProgression(5, "full", spellcasting), 3);
  assert.equal(maxSpellLevelForProgression(3, "pact", spellcasting), 2);
  assert.equal(maxSpellLevelForProgression(2, "half", spellcasting), 1);
  assert.equal(maxSpellLevelForProgression(1, "legacyHalf", spellcasting), 0);
  assert.equal(maxSpellLevelForProgression(2, "third", spellcasting), 0);
});

test("scroll level prefers the stable identifier and retains name fallback", () => {
  assert.equal(parseScrollLevel({ system: { identifier: "spell-scroll-3rd-level" }, name: "Localized name" }), 3);
  assert.equal(parseScrollLevel({ name: "Spell Scroll 5th Level" }), 5);
  assert.equal(parseScrollLevel({ identifier: "spell-scroll-cantrip" }), 0);
});

test("Potion of Poison is explicitly excluded from recommendations", () => {
  assert.equal(isExcludedFromRecommendations({ identifier: "potion-of-poison" }), true);
  assert.equal(isExcludedFromRecommendations({ identifier: "potion-of-poison-resistance" }), false);
});

test("modern duplicate wins before rarity filtering while explicit legacy-only selection remains possible", () => {
  const legacy = { uuid: "legacy", packId: "dnd5e.items", normalizedName: "mirror of life trapping", sourcePriority: 1, rarity: "uncommon" };
  const modern = { uuid: "modern", packId: "dnd5e.equipment24", normalizedName: "mirror of life trapping", sourcePriority: 2, rarity: "veryRare" };
  assert.deepEqual(preferCanonicalSources([legacy, modern], [legacy.packId, modern.packId]), [modern]);
  assert.deepEqual(preferCanonicalSources([legacy, modern], [legacy.packId]), [legacy]);
});
