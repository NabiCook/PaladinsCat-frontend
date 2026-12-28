// rust-exception: rung 4. Runs in the existing Node-only frontend preview.
import { readFileSync } from "node:fs";
import { createMctsProjection, matchItemReferences } from "../public/app/discovery-mcts-data.mjs";
export { DATA_STATUS, MCTS_CAREER_ROW_FIELDS, integer, checkMarkers, restricted, utc } from "../public/app/discovery-mcts-data.mjs";

const data = path => JSON.parse(readFileSync(new URL("../public/" + path, import.meta.url), "utf8"));
const catalogue = data("data/champion-data.json");
const champions = new Map(Object.entries(data("app/champion-titles.json").championIds)
  .map(([slug, id]) => [Number(id), catalogue[slug]]));
const buildIds = data("data/paladins-mcts-build-ids.json");
const cards = new Map(data("data/paladins-card-reference.json").map(row => [row.id, row]));
const talents = new Map(data("data/paladins-talent-reference.json").map(row => [row.id, row]));
const items = matchItemReferences(data("data/paladins-items-reference.json"), data("data/paladins-active-items.json"));
export const { championName, factPlayerFor, normalizeCareer, normalizeLoadouts, normalizeDetail } =
  createMctsProjection({champions, cards, talents, items, buildIds});
