import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { mapImagePath, mapLoadingImagePath, matchMapImagePath, matchMapImageSources } from "../lib/map-images.ts";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(testDir, "..");

test("LIVE map names resolve to published overhead artwork", () => {
  assert.equal(mapImagePath("LIVE Frog Isle"), "/images/maps/Frog_Isle_Overhead_Layout.png");
  assert.equal(mapImagePath("Frog Isle"), "/images/maps/Frog_Isle_Overhead_Layout.png");
  assert.equal(mapImagePath("LIVE Warder's Gate"), "/images/maps/Warders_Gate_Overhead_Layout.png");
  assert.equal(mapImagePath("LIVE Splitstone Quarry"), "/images/maps/Splotstone_Quarry_Overhead_Layout.png");
});

test("site wallpaper selection is independent of ranked queue labels", () => {
  assert.equal(mapImagePath("Ranked Frog Isle"), "/images/maps/Frog_Isle_Overhead_Layout.png");
  assert.equal(mapImagePath("Ranked Stone Keep (Classic)"), "/images/maps/Stone_Keep_Overhead_Layout.png");
});

test("maps with published loading art never fall back to a missing filename", () => {
  assert.equal(mapImagePath("LIVE Timber Mill"), "/images/maps/Timber_Mill_Loading.png");
  assert.equal(mapImagePath("Ranked Timber Mill"), "/images/maps/Timber_Mill_Loading.png");
  assert.equal(mapImagePath("Frozen Guard"), "/images/maps/Frozen_Guard_Loading.png");
  assert.equal(mapImagePath("Trade District"), "/images/maps/Trade_District_Loading.png");
  assert.equal(mapImagePath("Magistrate's Archives"), "/images/maps/Magistrates_Archives_Loading.png");
  assert.equal(mapImagePath("LIVE Magistrate's Archives (Onslaught)"), "/images/maps/Magistrates_Archives_Loading.png");
});

test("map detail heroes use dedicated Fandom loading artwork", () => {
  const expected = {
    "Ascension Peak": "Ascension_Peak_Loading",
    Brightmarsh: "Brightmarsh_Loading",
    "Dragon Arena": "Dragon_Arena_Loading",
    "Fish Market": "Fish_Market_Loading",
    "Foreman's Rise": "Foremans_Rise_Loading",
    "Frog Isle": "Frog_Isle_Loading",
    "Jaguar Falls": "Jaguar_Falls_Loading",
    "Serpent Beach": "Serpent_Beach_Loading",
    "Snowfall Junction": "Snowfall_Junction_Loading",
    "Splitstone Quarry": "Splitstone_Quarry_Loading",
    "Stone Keep": "Stone_Keep_Loading",
    "Stone Keep (Classic)": "Stone_Keep_Loading",
    "Stone Keep V2 Night": "Stone_Keep_Loading",
    "Warder's Gate": "Warders_Gate_Loading",
    Bazaar: "Bazaar_Loading",
    "Ice Mines": "Ice_Mines_Loading",
  };

  for (const [mapName, stem] of Object.entries(expected)) {
    assert.equal(mapLoadingImagePath(mapName), `/images/maps/${stem}.png`);
  }
  assert.equal(mapLoadingImagePath("Hole"), "/images/maps/Test_Maps_Loading.png");
  assert.equal(mapLoadingImagePath("Sniper Haven"), "/images/maps/Test_Maps_Loading.png");
});

test("scoreboard artwork is independent of queue labels and site wallpapers", () => {
  assert.equal(matchMapImagePath("Frog Isle"), "/images/maps/Match_Frog_Isle.png");
  assert.equal(matchMapImagePath("Ranked Frog Isle"), "/images/maps/Match_Frog_Isle.png");
  assert.equal(matchMapImagePath("LIVE Magistrate's Archives (Onslaught)"), "/images/maps/Match_Magistrates_Archives.png");
  assert.equal(matchMapImagePath("Ranked Stone Keep (Classic)"), "/images/maps/Match_Stone_Keep_Classic.png");
});

test("AVIF remains the preferred scoreboard source with genuine PNG fallback", () => {
  assert.deepEqual(matchMapImageSources("Timber Mill"), {
    avif: "/images/maps/Match_Timber_Mill.avif",
    png: "/images/maps/Match_Timber_Mill.png",
  });
});

// The original prototype directory predates the repository split. Keep the
// approved pairs from documents/05-operations/records/scoreboard-map-image-review.md.
const approved = new Map([
  ["Abyss", "Match_Abyss"],
  ["Ascension Peak", "Match_Ascension_Peak"],
  ["Bazaar", "Match_Bazaar"],
  ["Brightmarsh", "Match_Brightmarsh"],
  ["Dawnforge", "Match_Dawnforge"],
  ["Dragon Arena", "Match_Dragon_Arena"],
  ["Fish Market", "Match_Fish_Market"],
  ["Foreman's Rise", "Match_Foremans_Rise"],
  ["Frostbite Cavern", "Match_Frostbite_Cavern"],
  ["Frozen Guard", "Match_Frozen_Guard"],
  ["Frog Isle", "Match_Frog_Isle"],
  ["Greenwood Outpost", "Match_Greenwood_Outpost"],
  ["Hidden Temple", "Match_Hidden_Temple"],
  ["Ice Mines", "Match_Ice_Mines"],
  ["Jaguar Falls", "Match_Jaguar_Falls"],
  ["Magistrate's Archives", "Match_Magistrates_Archives"],
  ["Marauder's Port", "Match_Marauders_Port"],
  ["Primal Court", "Match_Primal_Court"],
  ["Serpent Beach", "Match_Serpent_Beach"],
  ["Shattered Desert", "Match_Shattered_Desert"],
  ["Shooting Range", "Match_Shooting_Range"],
  ["Snowfall Junction", "Match_Snowfall_Junction"],
  ["Splitstone Quarry", "Match_Splitstone_Quarry"],
  ["Stone Keep", "Match_Stone_Keep"],
  ["Stone Keep Classic", "Match_Stone_Keep_Classic"],
  ["Stone Keep V2 Night", "Match_Stone_Keep_V2_Night"],
  ["Test Maps", "Match_Test_Maps"],
  ["Throne", "Match_Throne"],
  ["Timber Mill", "Match_Timber_Mill"],
  ["Trade District", "Match_Trade_District"],
  ["Tutorial", "Match_Tutorial"],
  ["Warder's Gate", "Match_Warders_Gate"],
]);

test("the 32 approved map pairs and MCTS variants resolve in the app and the shipped scoreboard", async () => {
  const source = await readFile(path.join(repositoryRoot, "public/app/discovery-scoreboard.js"), "utf8");
  const begin = source.indexOf('const De="Match_Test_Maps"');
  const end = source.indexOf("const Fe=", begin);
  assert.ok(begin >= 0 && end > begin);
  const bundled = runInNewContext(source.slice(begin,end)+";Re");
  assert.equal(approved.size, 32);
  const cases = new Map([...approved,
    ["Stone Keep (Night)", "Match_Stone_Keep_V2_Night"],
    ["Ranked Stone Keep (Day)", "Match_Stone_Keep"],
    ["Stone Keep V1", "Match_Stone_Keep_Classic"],
    ["Trade District (Classic)", "Match_Trade_District"],
    ["Timber Mill (Classic)", "Match_Timber_Mill"],
    ["Warder's Gate (Classic)", "Match_Warders_Gate"],
    ["Serpent Beach (Classic)", "Match_Serpent_Beach"],
    ["Jaguar Falls V2", "Match_Jaguar_Falls"],
    ["Shooting Range Local", "Match_Shooting_Range"],
    ["Forgotten Altar", "Match_Primal_Court"],
    ["Dark Tides", "Match_Marauders_Port"],
    ["Corrupted Burrow", "Match_Brightmarsh"],
    ["WIP Moss Garden", "Match_Test_Maps"],
  ]);
  for (const [name, stem] of cases) {
    const sources = matchMapImageSources(name);
    assert.equal(sources.png, '/images/maps/'+stem+'.png');
    assert.deepEqual({...bundled(name)}, sources);
    await Promise.all(Object.values(sources).map(src => access(path.join(repositoryRoot,"public",src))));
  }
});
