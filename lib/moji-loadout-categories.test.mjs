import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Verified against Moji's in-game level-one loadout screen, 2026-12-14.
// Review changes against the game. The wiki still groups Spit under Familiar Spray.
test('Moji loadout categories match the in-game card groups', () => {
  const { moji } = JSON.parse(readFileSync('public/data/champion-data.json', 'utf8'));
  const groups = {
    'Magic Shield': ['Cozy', 'Glimmer', 'Harmonious', 'Shimmering'],
    Scamper: ['Boop', 'Scoot', 'Scurry', 'Wobbles'],
    Spit: ['Dense Woods', 'Greater Good', 'Morning Breath', "Nature's Blessing"],
    General: ['Fluffy', 'Symbiotic', 'Peppy', 'Will-o-the-Wisp'],
  };
  assert.equal(moji.loadouts.length, 16);
  for (const [category, names] of Object.entries(groups)) {
    const cards = moji.loadouts.filter(card => card.category === category);
    assert.deepEqual(cards.map(card => card.name).sort(), [...names].sort(), category);
    if (category !== 'General') {
      assert.equal(moji.skills.filter(skill => skill.name === category).length, 1);
    }
  }
});
