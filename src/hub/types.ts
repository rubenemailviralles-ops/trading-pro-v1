/** The rows of supabase/migrations/20270101220000_hub.sql, as the app reads them. */
export interface Person { id: string; handle: string; name: string; hue: number; is_staff: boolean }
export interface Me extends Person { bio: string; open_to_messages: boolean; is_banned: boolean; created_at: string }

export interface Room {
  id: string;
  kind: 'global' | 'community' | 'competition' | 'direct';
  name: string;
  about: string;
  community_id: string | null;
  competition_id: string | null;
  person: Pick<Person, 'id' | 'handle' | 'name' | 'hue'> | null;
  last: { id: number; body: string; created_at: string; author_id: string; has_picture: boolean } | null;
  unread: number;
}

export type Role = 'owner' | 'admin' | 'member';
export interface Community { id: string; name: string; about: string; hue: number; is_private: boolean; member_count: number; created_at: string; role?: Role }
export interface Member { user_id: string; role: Role; joined_at: string }

export interface Idea { pair: string; direction: 'long' | 'short'; entry?: number; stop?: number; target?: number }
export type Reaction = 'up' | 'fire' | 'bull' | 'bear' | 'laugh' | 'eyes';
export interface Message {
  id: number;
  room_id: string;
  author_id: string;
  body: string;
  reply_to: number | null;
  picture: string | null;
  system_id: string | null;
  idea: Idea | null;
  reactions: Partial<Record<Reaction, string[]>>;
  is_removed: boolean;
  created_at: string;
  edited_at: string | null;
}

export interface SharedSystem { id: string; author_id: string; community_id: string | null; name: string; description: string; rules: string[]; copies: number; created_at: string }

export type Kind = 'live' | 'test';
export interface Stats {
  kind: Kind;
  system_id: string | null;
  trades: number;
  win_rate: number;
  total_r: number;
  avg_r: number;
  profit_factor: number | null;
  drawdown_r: number;
  curve: number[];
}
export interface PersonStats extends Stats { user_id: string; updated_at: string }

export interface CompetitionRules {
  name: string;
  about: string;
  kind: Kind;
  scoring: 'r' | 'money';
  account: 'any' | 'real' | 'demo';
  broker_only: boolean;
  markets: string[];
  max_trades: number | null;
  minutes_per_trade: number | null;
  minutes_per_person: number | null;
  can_join_late: boolean;
  starts_at: string;
  ends_at: string | null;
}
export interface Competition extends CompetitionRules { id: string; community_id: string | null; host_id: string | null; ended_at: string | null; created_at: string }
export interface Entry { competition_id: string; user_id: string; joined_at: string; show_money: boolean; has_left: boolean; is_removed: boolean }

export interface BoardTrade {
  user_id: string;
  trade_id: string;
  pair: string;
  direction: 'long' | 'short' | null;
  entry: number | null;
  stop: number | null;
  target: number | null;
  exit: number | null;
  r: number | null;
  money: number | null;
  currency: string | null;
  source: 'broker' | 'typed' | 'test';
  account: 'real' | 'demo' | null;
  is_open: boolean;
  opened_at: string;
  closed_at: string | null;
  counts: boolean;
  score_r: number;
  score_money: number;
  why: string | null;
}

export interface Report { id: number; reporter_id: string | null; person_id: string | null; kind: 'message' | 'person' | 'community' | 'system' | 'competition'; reason: string; excerpt: string; community_id: string | null; created_at: string }

export interface Home { me: Me | null; blocked: string[]; communities: Community[]; reports: number; rooms: Room[] }
