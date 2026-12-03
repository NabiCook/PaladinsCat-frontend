/** Render the client-side match scoreboard with teams, bans, ranks, loadouts, and totals. · refs: none */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { MatchBan, MatchData, MatchPlayerDetail } from "@/lib/api-client";
import { fallbackChampionIcon, getChampionIconSafe } from "@/lib/champion-icons";
import { championSlug } from "@/lib/utils";
import { matchMapImageSources } from "@/lib/map-images";
import { getRankIconPath, resolveEffectiveTier, TIER_NAMES } from "@/lib/tier-utils";
import { parseBackendDate } from "@/lib/time-format";
import CanonicalTalentImage from "@/components/canonical-talent-image";
import MatchExportButton from "./match-export-button";
import { computeDamageStats } from "./format";
import { getPartyNumber } from "./party-badge";
import type { MatchResultPlayer } from "./types";
import { MatchPlayerLink, MatchPlayerReference, matchPlayerKey } from "./player-identity";
import { useLocalization } from "@/lib/localization-context";
import PlatformIcon from "@/components/platform-icon";

type BrowserScoreboardProps = {
  match: MatchData;
  queueLabel: string;
  team1: MatchResultPlayer[];
  team2: MatchResultPlayer[];
  bans: MatchBan[];
};

type Metrics = {
  credits: number;
  objective: number;
  damage: number;
  taken: number;
  shielding: number;
  healing: number;
};

const CANVAS_WIDTH = 2048;
const CANVAS_HEIGHT = 1152;

function value(input: unknown) {
  const parsed = Number(input);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanMapName(map: string) {
  return map.replace(/^(?:(?:Ranked|Live|WIP)\s+)+/i, "").replace(/\bv\d+\b/ig, "").trim() || map;
}

function cleanQueueMode(queueLabel: string) {
  return queueLabel.replace(/^(?:Ranked|Casual)\s+/i, "").trim() || queueLabel;
}

function utcTimestamp(value: string, locale: string) {
  const date = parseBackendDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

function metricsFor(player: MatchPlayerDetail): Metrics {
  return {
    credits: value(player.gold_earned),
    objective: value(player.objective_assists),
    damage: computeDamageStats(player).totalDamage,
    taken: value(player.damage_taken),
    shielding: value(player.damage_mitigated),
    healing: value(player.healing),
  };
}

function tierFor(player: MatchResultPlayer) {
  const rawTier = Number(player.profileData?.kbmTier ?? player.matchData.tier ?? player.matchData.league_tier);
  const tier = Number.isFinite(rawTier) && rawTier >= 0 ? Math.min(27, Math.round(rawTier)) : 0;
  const rank = player.profileData?.kbmRank && player.profileData.kbmRank > 0 ? player.profileData.kbmRank : 0;
  return { tier, rank, effective: resolveEffectiveTier(tier, rank) };
}

function TeamRows({ team }: { team: MatchResultPlayer[] }) {
  const { formatNumber, t } = useLocalization();
  const players = team.slice(0, 5);
  const metrics = players.map((entry) => metricsFor(entry.matchData));
  const maximum = (key: keyof Metrics) => Math.max(0, ...metrics.map((entry) => entry[key]));

  return players.map((entry, index) => {
    const player = entry.matchData;
    const stat = metrics[index]!;
    const talent = entry.factData?.talents?.[0];
    const championHref = player.champion_name ? `/champions/${championSlug(player.champion_name)}` : null;
    const talentHref = talent?.talent_id && player.champion_name
      ? `/stats/loadouts/${championSlug(player.champion_name)}?talentId=${talent.talent_id}`
      : null;
    const tier = tierFor(entry);
    const party = getPartyNumber(player);
    const peak = (key: keyof Metrics, onlyIfPositive = false) => stat[key] === maximum(key) && (!onlyIfPositive || stat[key] > 0);

    const cheater = Boolean(entry.profileData?.cheater);

    return (
      <div className={`player-row grid-row${cheater ? " cheater-row" : ""}`} key={matchPlayerKey(player)}>
        {cheater && (
          <span
            className="cheater-banner"
            aria-hidden="true"
            style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none" }}
          />
        )}
        <div className="champion-wrap">
          {championHref ? (
            <Link href={championHref} aria-label={t("generated.matches.value1ChampionPage", { value1: player.champion_name })} title={player.champion_name}>
              <img className="champion-icon" src={getChampionIconSafe(player.champion_name, player.champion_id)} alt={player.champion_name} onError={fallbackChampionIcon} />
            </Link>
          ) : <img className="champion-icon" src={getChampionIconSafe(player.champion_name, player.champion_id)} alt={player.champion_name || ""} onError={fallbackChampionIcon} />}
          {party != null && <span className="party-badge" title={t("generated.matches.partyValue1", { value1: party })}>{party}</span>}
        </div>
        <div className="rank"><img src={getRankIconPath(tier.tier, tier.rank)} alt={tier.effective.displayName} title={tier.effective.displayName} /></div>
        <div className="level">{formatNumber(entry.profileData?.level)}</div>
        <div className="player"><div className="player-name-line"><PlatformIcon platform={entry.profileData?.platform ?? player.platform} /><MatchPlayerLink player={player} className="player-name block" /></div><MatchPlayerReference player={player} className="player-sub block hover:text-violet-200" /></div>
        <div className="player-elo">{formatNumber(entry.profileData?.queueElo, { maximumFractionDigits: 0 })}</div>
        {talent && talentHref ? (
          <Link href={talentHref} className="talent-link" title={talent.talent_name ?? t("generated.matches.talent")} aria-label={t("generated.matches.value1TalentPage", { value1: talent.talent_name ?? t("generated.matches.talent") })}>
            <CanonicalTalentImage
              talentId={talent.talent_id}
              talentName={talent.talent_name}
              className="talent-icon"
              alt={talent.talent_name ?? t("generated.matches.talent")}
              loading="eager"
            />
          </Link>
        ) : talent ? (
          <CanonicalTalentImage
            talentId={talent.talent_id}
            talentName={talent.talent_name}
            className="talent-icon"
            alt={talent.talent_name ?? t("generated.matches.talent")}
            loading="eager"
          />
        ) : <div className="talent-icon" aria-label={t("generated.matches.talentUnavailable")}>—</div>}
        <Metric className="credits" value={stat.credits} peak={peak("credits")} icon="/images/icons/Currency_Credits.avif" />
        <div className="metric kda">{player.kills} / {player.deaths} / {player.assists}</div>
        <Metric className="obj" value={stat.objective} peak={peak("objective")} />
        <Metric className="damage" value={stat.damage} peak={peak("damage")} />
        <Metric className="taken" value={stat.taken} peak={peak("taken")} />
        <Metric className="shield" value={stat.shielding} peak={peak("shielding", true)} />
        <Metric className="heal" value={stat.healing} peak={peak("healing", true)} />
      </div>
    );
  });
}

function Metric({ className, value: amount, peak, icon }: { className: string; value: number; peak: boolean; icon?: string }) {
  const { formatNumber } = useLocalization();
  return <div className={`metric ${className}${peak ? " peak" : ""}`}>{icon && <img src={icon} alt="" />}{formatNumber(amount)}</div>;
}

function TeamSummary({ label, won, team, teamNumber }: { label: string; won: boolean; team: MatchResultPlayer[]; teamNumber: 1 | 2 }) {
  const { formatNumber, t } = useLocalization();
  const compact = (amount: number) => formatNumber(amount, { notation: "compact", maximumFractionDigits: 1 });
  const players = team.slice(0, 5);
  const rows = players.map((entry) => metricsFor(entry.matchData));
  const total = (key: keyof Metrics) => rows.reduce((sum, entry) => sum + entry[key], 0);
  const average = (get: (player: MatchResultPlayer) => number | null) => {
    const values = players.map(get).filter((entry): entry is number => entry != null && Number.isFinite(entry));
    return values.length ? Math.round(values.reduce((sum, entry) => sum + entry, 0) / values.length) : null;
  };
  const kda = players.reduce((sum, entry) => [sum[0] + entry.matchData.kills, sum[1] + entry.matchData.deaths, sum[2] + entry.matchData.assists], [0, 0, 0]);
  const averageLevel = average((entry) => entry.profileData?.level ?? null);
  const averageElo = average((entry) => entry.profileData?.queueElo ?? null);

  return (
    <div className={`team-bar team-${teamNumber === 1 ? "one" : "two"} grid-row`} id={`team-${teamNumber === 1 ? "one" : "two"}-summary`}>
      <div className="team-heading"><div className="team-name">{label} <span className="result">{won ? t("generated.matches.win") : t("generated.matches.defeat")}</span></div></div>
      <div className="team-total level-total average-total" title={t("generated.matches.averageLevel")}><span className="team-average-label">{t("generated.matches.avg")}</span>{formatNumber(averageLevel)}</div>
      <div className="team-total elo-total average-total" title={t("generated.matches.averageElo")}><span className="team-average-label">{t("generated.matches.avg")}</span>{formatNumber(averageElo)}</div>
      <div className="team-total credits-total" title={t("generated.matches.totalCredits")}><img src="/images/icons/Currency_Credits.avif" alt="" />{compact(total("credits"))}</div>
      <div className="team-total kda-total" title={t("generated.matches.teamKDA")}>{kda.join(" / ")}</div>
      <div className="team-total objective-total" title={t("generated.matches.totalObjectiveTime")}>{formatNumber(total("objective"))}</div>
      <div className="team-total damage-total" title={t("generated.matches.totalDamage")}>{compact(total("damage"))}</div>
      <div className="team-total taken-total" title={t("generated.matches.totalDamageTaken")}>{compact(total("taken"))}</div>
      <div className="team-total shield-total" title={t("generated.matches.totalShielding")}>{compact(total("shielding"))}</div>
      <div className="team-total healing-total" title={t("generated.matches.totalHealing")}>{compact(total("healing"))}</div>
    </div>
  );
}

/**
 * Present match players and derived score metrics using localized, linkable team rows.  Returns: `React.JSX.Element`. · refs: none
 * I/O types: `{ match, queueLabel, team1, team2, bans }: BrowserScoreboardProps -> JSX.Element`.
 */
export default function BrowserScoreboard({ match, queueLabel, team1, team2, bans }: BrowserScoreboardProps) {
  const { formatNumber, locale, t } = useLocalization();
  const formatMatchDuration = (seconds: number) => {
    const total = Math.max(0, Math.floor(value(seconds)));
    return t("common.format.clock", {
      minutes: formatNumber(Math.floor(total / 60), { minimumIntegerDigits: 2, useGrouping: false }),
      seconds: formatNumber(total % 60, { minimumIntegerDigits: 2, useGrouping: false }),
    });
  };
  const previewRef = useRef<HTMLDivElement>(null);
  const scoreboardRef = useRef<HTMLElement>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const mapName = useMemo(() => cleanMapName(match.map), [match.map]);
  const modeName = useMemo(() => cleanQueueMode(queueLabel), [queueLabel]);
  const ranked = match.is_ranked;
  const custom = Boolean(
    match.is_custom || match.stats_scope === "custom" || match.participant_model === "custom",
  );
  const { leftBans, rightBans } = useMemo(() => {
    const orderedBans = [...bans].sort((a, b) => value(a.ban_slot) - value(b.ban_slot));

    // Ban slots represent alternating draft turns: Team 1 takes odd slots and Team 2 takes even slots.
    return {
      leftBans: orderedBans.filter((ban) => value(ban.ban_slot) % 2 === 1).slice(0, 4),
      rightBans: orderedBans.filter((ban) => value(ban.ban_slot) > 0 && value(ban.ban_slot) % 2 === 0).slice(0, 4),
    };
  }, [bans]);
  const averageTier = Math.floor([...team1, ...team2].reduce((sum, player) => sum + tierFor(player).tier, 0) / Math.max(1, team1.length + team2.length));

  useEffect(() => {
    const node = previewRef.current;
    if (!node) return;
    const resize = () => {
      const availableWidth = node.getBoundingClientRect().width;
      if (availableWidth <= 0) return;

      // Do not impose a minimum scale here. Narrow mobile containers can need
      // less than 0.2× to contain the full 2048px canvas; flooring the scale
      // made the healing/right-edge columns overflow the clipped preview.
      setPreviewScale(Math.min(1, availableWidth / CANVAS_WIDTH));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const banIcons = (entries: MatchBan[]) => entries.map((ban, index) => (
    <span className="ban-pick" key={`${ban.champion_id}-${index}`}><img src={getChampionIconSafe(ban.champion_name)} alt={ban.champion_name ?? t("generated.matches.bannedChampion")} /></span>
  ));
  const mapImage = matchMapImageSources(match.map);

  return (
    <section id="browser-scoreboard" data-theme="dark" aria-label={t("generated.matches.matchScoreboardImage")}>
      <div className="mb-2 flex justify-end"><MatchExportButton matchId={match.match_id} target={scoreboardRef} /></div>
      <div ref={previewRef} className="relative w-full overflow-hidden" style={{ height: `${CANVAS_HEIGHT * previewScale}px` }}>
        <div className="viewport" style={{ width: CANVAS_WIDTH, maxWidth: "none", transform: `scale(${previewScale})`, transformOrigin: "top left" }}>
          <div className="scoreboard-canvas">
            <section ref={scoreboardRef} className="scoreboard" aria-label={t("generated.matches.paladinsMatchScoreboard")}>
              <img className="scoreboard-map-preview" src={mapImage.avif} alt="" aria-hidden="true" fetchPriority="high" decoding="async" />
              {/* Keep an export-only PNG child for html-to-image, but omit src
                  until export so normal page loads do not fetch 3-7 MB twice. */}
              <img className="scoreboard-map" data-export-src={mapImage.png} alt="" aria-hidden="true" />
              <header className="hero">
                <div className="match-identity">
                  <div className="brand-line">
                    <span className="brand-name"><img src="/images/icons/paladinscat.avif" alt="" /> {t("generated.matches.paladinscat")}</span>
                    <div className="status-tags">
                      <span className={`status-tag ${ranked ? "ranked" : custom ? "custom" : "casual"}`}>
                        {ranked ? t("generated.matches.ranked") : custom ? t("generated.operations.projectsCustom") : t("generated.matches.casual")}
                      </span>
                      {match.limited && <span className="status-tag limited" title={match.limited_reason || undefined}>{t("generated.matches.limited")}</span>}
                      {match.broken && !match.recovered && !match.limited && <span className="status-tag broken">{t("generated.matches.broken")}</span>}
                      {match.recovered && <span className="status-tag recovered">{t("generated.matches.recovered")}</span>}
                      {match.private && <span className="status-tag private">{t("generated.matches.private")}</span>}
                    </div>
                  </div>
                  <div className="map-line"><div className={`map-name${mapName.length > 19 ? " long" : ""}`}>{mapName}</div></div>
                  <div className="match-context"><span>{match.region || "—"}</span><span>{modeName}</span></div>
                </div>
                <div className={`score${ranked ? "" : " casual"}`}>
                  {ranked && <div className="score-bans left"><span className="ban-label">{t("generated.matches.bans")}</span><div className="ban-picks">{banIcons(leftBans)}</div></div>}
                  <span className="score-number team-one-score">{match.team1_score ?? "?"}</span><span className="score-separator">/</span><span className="score-number team-two-score">{match.team2_score ?? "?"}</span>
                  {ranked && <div className="score-bans right"><span className="ban-label">{t("generated.matches.bans")}</span><div className="ban-picks">{banIcons(rightBans)}</div></div>}
                </div>
                <div className={`match-meta${ranked ? "" : " casual-meta"}`}>
                  <div className="tier-meta" aria-hidden={!ranked}><img src={getRankIconPath(averageTier, 0)} alt={ranked ? TIER_NAMES[averageTier] ?? t("generated.matches.unranked") : ""} /><div><div className="meta-value">{TIER_NAMES[averageTier] ?? t("generated.matches.unranked")}</div><div className="meta-label">{t("generated.matches.avgTier")}</div></div></div>
                  <time className="timestamp-meta" dateTime={match.entry_datetime}>{utcTimestamp(match.entry_datetime, locale)}</time>
                  <div className="duration-meta"><div className="meta-value">{formatMatchDuration(match.duration_seconds)}</div><div className="meta-label">{t("generated.matches.duration")}</div></div>
                  <div className="match-id-meta"><div className="meta-value">{match.match_id}</div><div className="meta-label">{t("generated.matches.matchId")}</div></div>
                </div>
              </header>
              <div className="columns grid-row"><div>{t("generated.matches.party")}</div><div></div><div>{t("generated.matches.level")}</div><div>{t("generated.matches.player")}</div><div>{t("generated.matches.elo")}</div><div>{t("generated.matches.talent")}</div><div>{t("generated.matches.credits")}</div><div>{t("generated.matches.kDA")}</div><div>{t("generated.matches.obTime")}</div><div>{t("generated.matches.damage")}</div><div>{t("generated.matches.taken")}</div><div>{t("generated.matches.shielding")}</div><div>{t("generated.matches.healing")}</div></div>
              <div className="players" id="team-one"><TeamRows team={team1} /></div>
              <TeamSummary label={t("generated.matches.team1")} won={match.winning_task_force === 1} team={team1} teamNumber={1} />
              <div className="players" id="team-two"><TeamRows team={team2} /></div>
              <TeamSummary label={t("generated.matches.team2")} won={match.winning_task_force === 2} team={team2} teamNumber={2} />
            </section>
          </div>
        </div>
      </div>
    </section>
  );
}
