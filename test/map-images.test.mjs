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

async function shippedScoreboardResolver() {
  const source = await readFile(path.join(repositoryRoot, "public/app/discovery-scoreboard.js"), "utf8");
  const begin = source.indexOf('const De="Match_Test_Maps"');
  const end = source.indexOf("const Fe=", begin);
  assert.ok(begin >= 0 && end > begin);
  return runInNewContext(source.slice(begin,end)+";Re");
}

test("the 32 approved map pairs and MCTS variants resolve in the app and the shipped scoreboard", async () => {
  const bundled = await shippedScoreboardResolver();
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

// Every alternate label in the 28 December live MCTS ticket game and queue
// tables, keyed to the ticket game name it selects. Source of record:
// paladinscat-backend src/paladinscat-core/src/queue/mcts_maps.json aliases.
const MCTS_TICKET_ALIASES = [
  ["LIVE Ice Mines", "Ice Mines"], ["LIVE Frog Isle", "Frog Isle"], ["LIVE Serpent Beach", "Serpent Beach (Classic)"], ["Ranked Frog Isle", "Frog Isle"],
  ["LIVE Frozen Guard", "Frozen Guard"], ["LIVE Timber Mill", "Timber Mill"], ["LIVE Shooting Range Local", "Shooting Range"], ["LIVE Jaguar Falls", "Jaguar Falls"],
  ["LIVE Throne (TDM)", "Throne"], ["Practice Timber Mill", "Timber Mill"], ["Practice Jaguar Falls", "Jaguar Falls"], ["WIP Crossing (Siege)", "WIP Crossing"],
  ["Ranked Serpent Beach", "Serpent Beach (Classic)"], ["Stone Keep V1", "Stone Keep (Classic)"], ["WIP Salt (Siege)", "WIP Salt"], ["Ranked Jaguar Falls", "Jaguar Falls"],
  ["Practice Serpent Beach", "Serpent Beach (Classic)"], ["Practice Fish Market", "Fish Market"], ["LIVE Shooting Range", "Shooting Range"], ["Practice Frog Isle", "Frog Isle"],
  ["LIVE Fish Market", "Fish Market"], ["WIP Waterway (Siege)", "WIP Waterway"], ["Ranked Fish Market", "Fish Market"], ["Ranked Timber Mill", "Timber Mill"],
  ["WIP Bog District (Siege)", "WIP Bog District"], ["Ranked Frozen Guard", "Frozen Guard"], ["Ranked Ice Mines", "Ice Mines"], ["Practice Frozen Guard", "Frozen Guard"],
  ["Practice Ice Mines", "Ice Mines"], ["WIP Snowfall Junction (Survival)", "Snowfall Junction"], ["LIVE Brightmarsh (Onslaught)", "Brightmarsh"], ["WIP Undercity (Siege)", "WIP Undercity"],
  ["WIP East Watch (Siege)", "WIP East Watch"], ["LIVE Primal Court (Onslaught)", "Primal Court"], ["Practice Primal Court (Onslaught)", "Primal Court"], ["LIVE Brightmarsh", "Brightmarsh"],
  ["Practice Brightmarsh", "Brightmarsh"], ["Ranked Brightmarsh", "Brightmarsh"], ["WIP Sand Bridge (Siege)", "WIP Sand Bridge"], ["LIVE Splitstone Quarry", "Splitstone Quarry"],
  ["Practice Splitstone Quarry", "Splitstone Quarry"], ["Ranked Splitstone Quarry", "Splitstone Quarry"], ["LIVE Foreman's Rise (Onslaught)", "Foreman's Rise"], ["Practice Foreman's Rise (Onslaught)", "Foreman's Rise"],
  ["LIVE Abyss (TDM)", "Abyss"], ["LIVE Trade District (TDM)", "Trade District"], ["LIVE Magistrate's Archives (Onslaught)", "Magistrate's Archives"], ["Practice Magistrate's Archives (Onslaught)", "Magistrate's Archives"],
  ["LIVE Bazaar", "Bazaar"], ["LIVE Snowfall Junction (TDM)", "Snowfall Junction"], ["WIP Sierra (Siege)", "WIP Sierra"], ["LIVE Foreman's Rise (TDM)", "Foreman's Rise"],
  ["LIVE Magistrate's Archives (TDM)", "Magistrate's Archives"], ["LIVE Ascension Peak", "Ascension Peak"], ["Practice Ascension Peak", "Ascension Peak"], ["Ranked Ascension Peak", "Ascension Peak"],
  ["Practice Abyss (TDM)", "Abyss"], ["Practice Snowfall Junction (TDM)", "Snowfall Junction"], ["LIVE Marauder's Port (Onslaught)", "Marauder's Port"], ["Practice Marauder's Port (Onslaught)", "Marauder's Port"],
  ["LIVE Dragon Arena (TDM)", "Dragon Arena"], ["Practice Dragon (TDM)", "Dragon Arena"], ["WIP Moss Garden (Siege)", "WIP Moss Garden"], ["LIVE Shattered Desert", "Shattered Desert"],
  ["Practice Shattered Desert", "Shattered Desert"], ["Ranked Shattered Desert", "Shattered Desert"], ["Practice Bazaar", "Bazaar"], ["Ranked Bazaar", "Bazaar"],
  ["LIVE Magistrate's Archives (KOTH)", "Magistrate's Archives"], ["LIVE Marauder's Port (KOTH)", "Marauder's Port"], ["LIVE Snowfall Junction (KOTH)", "Snowfall Junction"], ["LIVE Trade District Classic (KOTH)", "Trade District (Classic)"],
  ["LIVE Trade District (KOTH)", "Trade District"], ["LIVE Stone Keep (Night)", "Stone Keep (Night)"], ["LIVE Frostbite Cavern (Payload)", "Frostbite Cavern"], ["LIVE Hidden Temple (Payload)", "Hidden Temple"],
  ["Jaguar Falls Rework", "Jaguar Falls V2"], ["LIVE Stone Keep (Day)", "Stone Keep (Day)"], ["Practice Stone Keep (Night)", "Stone Keep (Night)"], ["Ranked Stone Keep V2 Night", "Stone Keep (Night)"],
  ["LIVE Warder's Gate", "Warder's Gate"], ["LIVE Dawnforge", "Dawnforge"], ["Practice Warder's Gate", "Warder's Gate"], ["Ranked Warder's Gate", "Warder's Gate"],
  ["Practice Dawnforge", "Dawnforge"], ["WIP Serpent Beach V2", "Serpent Beach"], ["LIVE Trade District (Classic)", "Trade District (Classic)"], ["Ranked Dawnforge", "Dawnforge"],
  ["LIVE Frostbite Cavern (Payload Custom)", "Frostbite Cavern"], ["LIVE Greenwood Outpost (Payload Custom)", "Greenwood Outpost"], ["LIVE Hidden Temple (Payload Custom)", "Hidden Temple"], ["LIVE Bazaar (Onslaught)", "Bazaar"],
  ["LIVE Snowfall Junction (Onslaught)", "Snowfall Junction"], ["LIVE Ascension Peak (Onslaught)", "Ascension Peak"], ["Primal Court (PvE)", "Forgotten Altar"], ["Marauder's Port (PvE)", "Dark Tides"],
  ["Brightmarsh (PvE)", "Corrupted Burrow"], ["WIP Primal Court (Survival)", "Primal Court"], ["Bazaar Onslaught (Custom)", "Bazaar"], ["Ascension Peak Onslaught (Custom)", "Ascension Peak"],
  ["Brightmarsh Onslaught (Custom)", "Brightmarsh"], ["Stone Keep V1 Custom", "Stone Keep (Classic)"], ["Warder's Gate V1 Custom", "Warder's Gate (Classic)"], ["Timber Mill V1 Custom", "Timber Mill (Classic)"],
  ["Warder's Gate Custom", "Warder's Gate"], ["Dragon's Call TDM (Custom)", "Dragon's Call"], ["Trade District Classic TDM (Custom)", "Trade District (Classic)"], ["Ranked Stone Keep (Classic)", "Stone Keep (Classic)"],
];

test("every MCTS ticket alias resolves to its ticket map's artwork in the app and the shipped scoreboard", async () => {
  const bundled = await shippedScoreboardResolver();
  assert.equal(MCTS_TICKET_ALIASES.length, 108);
  for (const [alias, ticketName] of MCTS_TICKET_ALIASES) {
    const expected = matchMapImageSources(ticketName);
    assert.equal(matchMapImageSources(alias).png, expected.png, alias);
    assert.deepEqual({...bundled(alias)}, expected, alias);
  }
});
