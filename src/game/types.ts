export type PaddleShape = 'standard' | 'elongated' | 'widebody' | 'open-throat';

export interface PaddleSpec {
  id: string;
  brand: string;
  model: string;
  price: number;
  shape: PaddleShape;
  thicknessMm: number;
  surface: string;
  core: string;
  stats: {
    power: number;      // 1-100
    control: number;    // 1-100
    spin: number;       // 1-100
    sweetSpot: number;  // 1-100
    reach: number;      // 1-100
    handSpeed: number;  // 1-100
  };
  pros: string[];
  cons: string[];
  visuals: {
    faceColor: string;
    faceSecondary: string;
    accentColor: string;
    edgeColor: string;
    gripColor: string;
    weaveStyle: 'carbon' | 'kevlar' | 'fiberglass' | 'gloss';
  };
}

export type GameMode = 'classic' | 'tournament' | 'multiplayer';
export type CourtMap = 'courtside' | 'vice_city' | 'block_party';

export type Difficulty = 'club' | 'competitive' | 'pro';

export type ShotType = 'drive' | 'dink' | 'lob' | 'slice' | 'smash' | 'serve';

export interface MultiplayerAction {
  kind: 'control' | 'shot' | 'aim';
  moveX?: number;
  moveZ?: number;
  shotType?: ShotType;
  charge?: number;
  aimX?: number;
  aimZ?: number;
}

export interface MultiplayerSnapshot {
  player: { x: number; z: number; vx: number; vz: number };
  opponent: { x: number; z: number; vx: number; vz: number };
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; inPlay: boolean; lastHitter: ServerSide | null; bouncesPlayer: number; bouncesOpponent: number; shotType: ShotType; touchedNet: boolean };
  playerScore: number;
  opponentScore: number;
  server: ServerSide;
  phase: CourtPhase;
  phaseTimer: number;
  matchWinner: ServerSide | null;
  lastCallout: string;
  lastCalloutType: MatchHudState['lastCalloutType'];
  lastShotSpeedMph: number;
  lastShotType: string;
  lastShotQuality: MatchHudState['lastShotQuality'];
  opponentName: string;
  screen: MatchHudState['screen'];
}

export type CourtPhase =
  | 'pre_serve'
  | 'serve_flight'
  | 'return_bounce_wait'
  | 'third_shot_bounce_wait'
  | 'rally'
  | 'point_over'
  | 'match_over';

export type ServerSide = 'player' | 'ai';

export interface OpponentProfile {
  id: string;
  name: string;
  title: string;
  style: string;
  difficulty: Difficulty;
  rating: string;
  shirtColor: string;
  shortsColor: string;
  accentColor: string;
  skinTone: string;
  hairColor: string;
  paddleId: string;
  speedScale: number;
  powerScale: number;
  dinkBias: number;     // 0..1
  lobBias: number;      // 0..1
  errorRate: number;    // base unforced error probability
  prize: number;
}

export interface TournamentBracket {
  active: boolean;
  stage: 'regular' | 'playoffs' | 'champion' | 'eliminated';
  season: number;
  regularWeek: number;
  champion: boolean;
  opponents: OpponentProfile[];
  regularSchedule: Array<Array<{ a: string; b: string }>>;
  standings: Array<{ id: string; name: string; played: number; wins: number; losses: number; pointsFor: number; pointsAgainst: number }>;
  playoffRound: 0 | 1 | 2;
  playoffRounds: Array<Array<{ a: string; b: string; winner: string | null }>>;
  playedOpponentIds: string[];
}

export interface PlayerSave {
  cash: number;
  ownedPaddleIds: string[];
  equippedPaddleId: string;
  wins: number;
  losses: number;
  tournamentsWon: number;
  streak: number;
  bestStreak: number;
  muted: boolean;
  hitSoundEnabled?: boolean;
  playerGuideEnabled?: boolean;
  opponentGuideEnabled?: boolean;
  courtMap?: CourtMap;
  musicMuted?: boolean;
  commentatorMuted?: boolean;
  commentatorVolume?: number;
  tournament: TournamentBracket | null;
}

export type RefereeSignal =
  | 'idle'
  | 'in'
  | 'out'
  | 'kitchen'
  | 'point_player'
  | 'point_ai'
  | 'sideout'
  | 'net';

export interface RefereeReviewState {
  active: boolean;
  status: 'reviewing' | 'overturned' | 'stands';
  calledLabel: 'OUT' | 'IN' | 'FAULT';
  verdictLabel: string;
  lineKind: 'baseline' | 'sideline' | 'kitchen' | 'service';
  distanceCm: number; // positive = in, negative = out
  ballX: number;
  ballZ: number;
  isNearSide: boolean;
}

export interface MatchHudState {
  screen: 'menu' | 'playing' | 'shop' | 'bracket' | 'result';
  mode: GameMode;
  localSide: ServerSide;
  practiceMode: boolean;
  difficulty: Difficulty;
  opponent: OpponentProfile;
  playerScore: number;
  aiScore: number;
  server: ServerSide;
  serveCourt: 'right' | 'left';
  phase: CourtPhase;
  targetScore: number;
  bounceRuleHint: string;
  rallyCount: number;
  lastCallout: string;
  lastCalloutType: 'info' | 'point' | 'fault' | 'winner' | 'sideout';
  commentary: {
    text: string;
    tone: 'normal' | 'hype' | 'fault' | 'matchpoint' | 'referee' | 'warm';
    speaker: 'commentator' | 'referee';
    id: number;
  } | null;
  refereeCall: {
    label: string;
    detail: string;
    signal: RefereeSignal;
    challengeable: boolean;
    id: number;
  } | null;
  challengesLeft: number;
  activeReview: RefereeReviewState | null;
  lastShotSpeedMph: number;
  lastShotType: string;
  lastShotQuality: '' | 'Pure' | 'Clean' | 'Stretched';
  skillChallenge: {
    id: string;
    title: string;
    metric: 'winners' | 'aces' | 'dinks' | 'longestRally';
    target: number;
    progress: number;
    completed: boolean;
    reward: number;
  };
  isServingNow: boolean;
  playerInKitchen: boolean;
  chargeRatio: number; // 0..1
  swingWindowActive: boolean;
  matchWinner: ServerSide | null;
  matchReward: {
    total: number;
    base: number;
    rallyBonus: number;
    streakBonus: number;
    tournamentBonus: number;
    challengeBonus: number;
  } | null;
  matchStats: {
    winners: number;
    aces: number;
    dinks: number;
    kitchenFaults: number;
    unforcedErrors: number;
    longestRally: number;
    durationSec: number;
  };
  cash: number;
  equippedPaddleId: string;
  paused: boolean;
}
