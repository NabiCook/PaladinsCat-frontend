// rust-exception: rung 4. Local storage for the existing Node dev server only.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Partition by relay as well as player. Only the projected, public history
// allowlist reaches this file. Stored observations never authorize a read.
export function historyStore(file, relay) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS observations (relay TEXT, player INTEGER, match INTEGER, observed TEXT, data TEXT, PRIMARY KEY(relay,player,match))");
  const upsert = db.prepare("INSERT OR REPLACE INTO observations VALUES (?, ?, ?, ?, ?)");
  const remove = db.prepare("DELETE FROM observations WHERE relay=? AND player=?");
  const rows = db.prepare("SELECT data FROM observations WHERE relay=? AND player=? ORDER BY json_extract(data,'$.entry_datetime') DESC, match DESC");
  const owners = db.prepare("SELECT player FROM observations WHERE relay=? AND match=? LIMIT 2");
  return {
    // A plain /matches/:id link can recover its context only if unambiguous.
    // The caller still has to revalidate the player's identity and history.
    observedPlayer(matchId) {
      const candidates = owners.all(relay, matchId);
      return candidates.length === 1 ? candidates[0].player : null;
    },
    save(id, current, observed) {
      db.exec("BEGIN");
      try {
        for (const row of current) upsert.run(relay, id, row.match_id, observed, JSON.stringify(row));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    older(id, current) {
      const seen = new Set(current.map(row => String(row.match_id)));
      return rows.all(relay, id).map(row => JSON.parse(row.data)).filter(row => !seen.has(String(row.match_id)));
    },
    purge(id) { remove.run(relay, id); },
    close() { db.close(); },
  };
}
