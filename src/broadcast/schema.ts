/**
 * The one event format shared by the static clip picker, the live Python server and the tests.
 * schema/commentary-event.schema.json is the same thing as JSON Schema.
 */
import type { Network, Role, Emotion } from './booths';
export const SCHEMA_VERSION = '1.1';
export type Urgency = 'INSTANT' | 'HIGH' | 'LOW';
export type Category = 'LIVE_PLAY' | 'HIGH_LEVERAGE_PLAY' | 'DEAD_BALL_FOUL' | 'DEAD_BALL_TIMEOUT' | 'DEAD_BALL_INJURY' | 'PERIOD_BREAK' | 'STUDIO';
export type PlayTag = 'TIPOFF' | 'THREE_POINTER_MADE' | 'DUNK_MADE' | 'LAYUP_MADE' | 'JUMPER_MADE' | 'SHOT_MISSED' | 'SHOT_BLOCKED' | 'TURNOVER_STEAL' | 'TURNOVER' | 'FOUL' | 'FOUL_TROUBLE' | 'FREE_THROW' | 'OFFENSIVE_REBOUND' | 'SHOT_CLOCK_VIOLATION' | 'TIMEOUT_BREAK' | 'SUBSTITUTION' | 'INJURY' | 'HALFTIME' | 'SECOND_HALF' | 'OVERTIME' | 'FINAL' | 'SELECTION_SUNDAY' | 'RADIO';
export interface TeamBlock { id: string; name: string; score: number; fouls: number; timeouts: number; rank: number | null; seed: number | null; record: string }
export interface Actor { player_id: string; name: string; say: string; class_year: string; position: string; game_points: number; game_rebounds: number; game_assists: number; season_ppg: number; foul_count: number; stamina: number }
export interface DraftLine { speaker: Role; emotion: Emotion; line: string }
export interface CommentaryEvent {
  schema_version: string; event_id: number;
  broadcast_config: { network: Network; network_name: string; announcers: Partial<Record<Role, string>>; crew: Partial<Record<Role, string>>; arena: string; arena_toughness_rank: number; is_tournament: boolean; tournament_round: string | null };
  game_state: { period: number; clock_seconds: number; home_team: TeamBlock; away_team: TeamBlock; active_run: { team: 'HOME' | 'AWAY' | null; points: number; opponent_points: number; duration_sec: number } };
  trigger_event: { category: Category; urgency: Urgency; play_type: PlayTag; side: 'HOME' | 'AWAY'; shot_distance_ft: number | null; is_clutch: boolean; actor: Actor | null };
  dynasty_context: { rivalry_game: boolean; coach: string | null; coach_hot_seat: boolean; fan_mood: number | null; seed_matchup: string | null; narrative_tags: string[] };
  covered_topics: string[];
  /** Lines the page already wrote for this moment. A server with no language model just voices these. */
  draft: DraftLine[];
}
export interface ServerSegment { speaker: Role | 'host' | 'caller' | 'coach'; text: string; audio_base64: string | null; emotion?: Emotion }
export interface ServerReply { event_id: number; topic_tag: string; segments: ServerSegment[] }
