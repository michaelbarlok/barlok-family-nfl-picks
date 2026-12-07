-- Playoff Fantasy: a private league for five, under /fantasy.
--
-- The admin and four friends draft offensive players (QB, RB, WR, TE) from
-- the NFL playoff teams — one player per team per roster: QB, 2 RB, 3 WR,
-- TE, FLEX — and score what those players do over the playoffs.
--
-- Members are Bowl Pick'em players (bowl_players), so they sign in with the
-- accounts they already have. Every table here is read and written only by
-- the server (service role): no client policies, except that a signed-in
-- person can read their own membership row (so the app switcher knows to
-- show Fantasy). Nobody else can see that the league exists.
--
-- Its own tables only — nothing in the NFL or Bowl tables changes.
-- Safe to run more than once.

-- One row per NFL season whose playoffs we play: 2026 is the playoffs of
-- the 2026 season (January–February 2027). Exactly one is current.
CREATE TABLE IF NOT EXISTS fantasy_seasons (
  season INTEGER PRIMARY KEY,
  is_current BOOLEAN NOT NULL DEFAULT false,
  -- setup: members, order, teams and player pool · drafting · drafted:
  -- playoffs under way · complete: Super Bowl over
  status VARCHAR(20) NOT NULL DEFAULT 'setup'
    CHECK (status IN ('setup', 'drafting', 'drafted', 'complete')),
  -- The playoff teams, as ESPN abbreviations (KC, PHI, …).
  playoff_teams TEXT[] NOT NULL DEFAULT '{}',
  pool_built_at TIMESTAMPTZ,
  ranks_pulled_at TIMESTAMPTZ,
  draft_started_at TIMESTAMPTZ,
  stats_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fantasy_seasons_single_current
  ON fantasy_seasons (is_current) WHERE is_current;

-- Who's in, and where they draft (1–5; null until the admin sets the order).
CREATE TABLE IF NOT EXISTS fantasy_members (
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES bowl_players(id) ON DELETE CASCADE,
  draft_slot INTEGER CHECK (draft_slot BETWEEN 1 AND 12),
  team_name VARCHAR(40),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season, player_id)
);
CREATE INDEX IF NOT EXISTS idx_fantasy_members_player ON fantasy_members (player_id);

-- The player pool: QBs, RBs, WRs and TEs on the playoff teams' rosters,
-- keyed by ESPN athlete id, ranked by Sleeper's season-long fantasy rank.
CREATE TABLE IF NOT EXISTS fantasy_players (
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  espn_id TEXT NOT NULL,
  sleeper_id TEXT,
  name TEXT NOT NULL,
  position VARCHAR(3) NOT NULL CHECK (position IN ('QB', 'RB', 'WR', 'TE')),
  team VARCHAR(4) NOT NULL,
  jersey VARCHAR(4),
  headshot TEXT,
  -- Sleeper: overall and positional rank by season fantasy points (PPR),
  -- the season's points and games played. Null when Sleeper has no rank.
  rank INTEGER,
  pos_rank INTEGER,
  season_pts NUMERIC(7, 2),
  games INTEGER,
  -- Sleeper's injury status: Questionable, Doubtful, Out, IR, …
  injury VARCHAR(20),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season, espn_id)
);

-- The draft: one row per pick, 1 … members × 8 (snake order).
CREATE TABLE IF NOT EXISTS fantasy_picks (
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  pick_no INTEGER NOT NULL CHECK (pick_no >= 1),
  member_id UUID NOT NULL REFERENCES bowl_players(id) ON DELETE CASCADE,
  espn_id TEXT NOT NULL,
  -- Who tapped it: the member, or the admin picking for them.
  picked_by UUID,
  picked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season, pick_no),
  UNIQUE (season, espn_id)
);

-- The playoff games, from ESPN (postseason weeks 1–3 and 5).
CREATE TABLE IF NOT EXISTS fantasy_games (
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  round VARCHAR(12) NOT NULL CHECK (round IN ('wildcard', 'divisional', 'conference', 'superbowl')),
  away VARCHAR(4),
  home VARCHAR(4),
  kickoff TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
  detail TEXT,
  away_score INTEGER,
  home_score INTEGER,
  winner VARCHAR(4),
  final_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ,
  PRIMARY KEY (season, event_id)
);

-- Each player's line in each playoff game, from ESPN's box score and
-- scoring plays, with the points it's worth.
CREATE TABLE IF NOT EXISTS fantasy_stats (
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  espn_id TEXT NOT NULL,
  team VARCHAR(4),
  pass_yd INTEGER NOT NULL DEFAULT 0,
  pass_td INTEGER NOT NULL DEFAULT 0,
  pass_int INTEGER NOT NULL DEFAULT 0,
  rush_yd INTEGER NOT NULL DEFAULT 0,
  rush_td INTEGER NOT NULL DEFAULT 0,
  rec INTEGER NOT NULL DEFAULT 0,
  rec_yd INTEGER NOT NULL DEFAULT 0,
  rec_td INTEGER NOT NULL DEFAULT 0,
  fum_lost INTEGER NOT NULL DEFAULT 0,
  two_pt INTEGER NOT NULL DEFAULT 0,
  points NUMERIC(7, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season, event_id, espn_id)
);

-- Stat corrections: a finished game's line that changed on a later check.
CREATE TABLE IF NOT EXISTS fantasy_corrections (
  id BIGSERIAL PRIMARY KEY,
  season INTEGER NOT NULL REFERENCES fantasy_seasons(season) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  espn_id TEXT NOT NULL,
  before_points NUMERIC(7, 2) NOT NULL,
  after_points NUMERIC(7, 2) NOT NULL,
  what TEXT,
  found_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fantasy_corrections_season ON fantasy_corrections (season, found_at DESC);

ALTER TABLE fantasy_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_picks ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_corrections ENABLE ROW LEVEL SECURITY;

-- The one thing a browser may read: whether you yourself are a member.
DROP POLICY IF EXISTS "Members can read their own membership" ON fantasy_members;
CREATE POLICY "Members can read their own membership" ON fantasy_members
  FOR SELECT TO authenticated USING (player_id = auth.uid());

-- This year's league: the 2026 season's playoffs.
INSERT INTO fantasy_seasons (season, is_current, status)
SELECT 2026, true, 'setup'
WHERE NOT EXISTS (SELECT 1 FROM fantasy_seasons WHERE is_current);
