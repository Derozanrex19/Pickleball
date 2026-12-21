import type { Difficulty, OpponentProfile, PlayerSave, TournamentBracket } from './types';

const STORAGE_KEY = 'courtline_pickleball_save_v1';
const CHARACTER_NAMES = [
  'John Wrexel Antopina', 'Gerard Luis Mandado', 'Justine Mhars Mumar', 'Michael Jay-r',
  'James Bryle Ochea', 'Baqs Baquero', 'JK Dagohoy', 'Dominic Tacatani', 'Francis Merc',
  'Sylvia', 'Pia', 'Christian Maglasang', 'Twinky Casidsid', 'Jholmer Damayo',
  'John Mark Alo', 'Christine Bicoy',
];

function shuffle<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

export const TOUR_OPPONENTS: OpponentProfile[] = [
  {
    id: 'maya-reyes',
    name: 'John Wrexel Antopina',
    title: 'Club Standout',
    style: 'Steady Dinker',
    difficulty: 'club',
    rating: '3.5 DUPR',
    shirtColor: '#e11d48',
    shortsColor: '#1e293b',
    accentColor: '#fda4af',
    skinTone: '#d6a47f',
    hairColor: '#1f1612',
    paddleId: 'slk-evo-control',
    speedScale: 0.70,
    powerScale: 0.72,
    dinkBias: 0.42,
    lobBias: 0.08,
    errorRate: 0.16,
    prize: 150,
  },
  {
    id: 'devon-brooks',
    name: 'Gerard Luis Mandado',
    title: 'Baseline Driver',
    style: 'Heavy Topspin',
    difficulty: 'club',
    rating: '3.8 DUPR',
    shirtColor: '#0284c7',
    shortsColor: '#0f172a',
    accentColor: '#7dd3fc',
    skinTone: '#7d5239',
    hairColor: '#151210',
    paddleId: 'luzz-pro-cannon',
    speedScale: 0.74,
    powerScale: 0.78,
    dinkBias: 0.25,
    lobBias: 0.07,
    errorRate: 0.14,
    prize: 150,
  },
  {
    id: 'kenji-sato',
    name: 'Justine Mhars Mumar',
    title: 'Spin Tactician',
    style: 'Angles & Drops',
    difficulty: 'competitive',
    rating: '4.3 DUPR',
    shirtColor: '#0f766e',
    shortsColor: '#1f2937',
    accentColor: '#5eead4',
    skinTone: '#e0bc9b',
    hairColor: '#171717',
    paddleId: 'sixzero-ruby-pro',
    speedScale: 0.80,
    powerScale: 0.84,
    dinkBias: 0.48,
    lobBias: 0.12,
    errorRate: 0.11,
    prize: 280,
  },
  {
    id: 'elena-novak',
    name: 'Michael Jay-r',
    title: 'Kitchen Wall',
    style: 'Fast Counters',
    difficulty: 'competitive',
    rating: '4.6 DUPR',
    shirtColor: '#f8fafc',
    shortsColor: '#334155',
    accentColor: '#38bdf8',
    skinTone: '#f0cbb0',
    hairColor: '#6d4c2f',
    paddleId: 'joola-scorpeus-pro4',
    speedScale: 0.84,
    powerScale: 0.88,
    dinkBias: 0.42,
    lobBias: 0.1,
    errorRate: 0.095,
    prize: 280,
  },
  {
    id: 'carlos-vega',
    name: 'James Bryle Ochea',
    title: 'Open Finalist',
    style: 'Aggressive All-Court',
    difficulty: 'competitive',
    rating: '4.9 DUPR',
    shirtColor: '#ea580c',
    shortsColor: '#111827',
    accentColor: '#fed7aa',
    skinTone: '#c68d65',
    hairColor: '#1c1512',
    paddleId: 'crbn-1x-power',
    speedScale: 0.88,
    powerScale: 0.92,
    dinkBias: 0.34,
    lobBias: 0.11,
    errorRate: 0.08,
    prize: 400,
  },
  {
    id: 'tessa-morales',
    name: 'Baqs Baquero',
    title: 'Tour Seed #2',
    style: 'Power & Lobs',
    difficulty: 'pro',
    rating: '5.3 DUPR',
    shirtColor: '#7c3aed',
    shortsColor: '#0f172a',
    accentColor: '#c4b5fd',
    skinTone: '#cfa07b',
    hairColor: '#231610',
    paddleId: 'selkirk-vanguard-power-air',
    speedScale: 0.90,
    powerScale: 0.95,
    dinkBias: 0.38,
    lobBias: 0.14,
    errorRate: 0.07,
    prize: 450,
  },
  {
    id: 'liam-chen',
    name: 'JK Dagohoy',
    title: 'Defending Champion',
    style: 'Pro Tour Precision',
    difficulty: 'pro',
    rating: '5.6 DUPR',
    shirtColor: '#111827',
    shortsColor: '#1f2937',
    accentColor: '#22c55e',
    skinTone: '#e6c1a0',
    hairColor: '#111111',
    paddleId: 'joola-perseus-pro4',
    speedScale: 0.95,
    powerScale: 1.0,
    dinkBias: 0.44,
    lobBias: 0.13,
    errorRate: 0.055,
    prize: 600,
  },
];

export function getClassicOpponent(difficulty: Difficulty): OpponentProfile {
  if (difficulty === 'club') return TOUR_OPPONENTS[0];
  if (difficulty === 'competitive') return TOUR_OPPONENTS[2];
  return TOUR_OPPONENTS[6];
}

const LEAGUE_PLAYERS: Array<{ id: string; name: string; title: string; style: string; base: number; shirt: string; accent: string }> = [
  { id: 'dominic-tacatani', name: 'Dominic Tacatani', title: 'Baseline Ace', style: 'Heavy Topspin', base: 2, shirt: '#db2777', accent: '#f9a8d4' },
  { id: 'francis-merc', name: 'Francis Merc', title: 'Counterpuncher', style: 'Fast Counters', base: 3, shirt: '#16a34a', accent: '#86efac' },
  { id: 'sylvia', name: 'Sylvia', title: 'Court General', style: 'Angles & Drops', base: 4, shirt: '#4f46e5', accent: '#a5b4fc' },
  { id: 'pia', name: 'Pia', title: 'Net Rusher', style: 'Fast Counters', base: 1, shirt: '#0891b2', accent: '#67e8f9' },
  { id: 'christian-maglasang', name: 'Christian Maglasang', title: 'Power Server', style: 'Power & Lobs', base: 5, shirt: '#b91c1c', accent: '#fca5a5' },
  { id: 'twinky-casidsid', name: 'Twinky Casidsid', title: 'Touch Artist', style: 'Steady Dinker', base: 4, shirt: '#c026d3', accent: '#f0abfc' },
  { id: 'jholmer-damayo', name: 'Jholmer Damayo', title: 'All-Court Threat', style: 'Aggressive All-Court', base: 6, shirt: '#475569', accent: '#cbd5e1' },
  { id: 'john-mark-alo', name: 'John Mark Alo', title: 'League Rookie', style: 'Angles & Drops', base: 0, shirt: '#ca8a04', accent: '#fde047' },
  { id: 'christine-bicoy', name: 'Christine Bicoy', title: 'Late Seed', style: 'Steady Dinker', base: 3, shirt: '#ca8a04', accent: '#fde047' },
];

export function createLeagueOpponents(): OpponentProfile[] {
  const extras = LEAGUE_PLAYERS.map((entry) => {
    const base = TOUR_OPPONENTS[entry.base];
    return {
      ...base,
      id: entry.id,
      name: entry.name,
      title: entry.title,
      style: entry.style,
      shirtColor: entry.shirt,
      accentColor: entry.accent,
      rating: `${(3.6 + (entry.base % 4) * 0.45).toFixed(1)} DUPR`,
      prize: 0,
    };
  });
  return [...TOUR_OPPONENTS, ...extras];
}

function createRegularSchedule(opponentIds: string[]): Array<Array<{ a: string; b: string }>> {
  const rotation = ['player', ...opponentIds];
  if (rotation.length % 2 !== 0) rotation.push('bye');
  const rounds: Array<Array<{ a: string; b: string }>> = [];
  for (let week = 0; week < rotation.length - 1; week++) {
    const fixtures = [] as Array<{ a: string; b: string }>;
    for (let i = 0; i < rotation.length / 2; i++) {
      const a = rotation[i];
      const b = rotation[rotation.length - 1 - i];
      if (a !== 'bye' && b !== 'bye') fixtures.push({ a, b });
    }
    rounds.push(fixtures);
    rotation.splice(1, 0, rotation.pop()!);
  }
  // Play ten opponents this season, leaving fresh names for
  // a changing playoff draw and keeping the regular season focused.
  const playerGames = rounds.filter((fixtures) => fixtures.some((match) => match.a === 'player' || match.b === 'player'));
  return shuffle(playerGames).slice(0, 10);
}

export function createTournamentBracket(season = 1): TournamentBracket {
  // Reorder all rivals before the random schedule is generated.
  const pool = shuffle(createLeagueOpponents());
  const standings = [
    { id: 'player', name: 'You', played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 },
    ...pool.map((o) => ({ id: o.id, name: o.name, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 })),
  ];
  return {
    active: true,
    stage: 'regular',
    season,
    regularWeek: 0,
    champion: false,
    opponents: pool,
    regularSchedule: createRegularSchedule(pool.map((o) => o.id)),
    standings,
    playoffRound: 0,
    playoffRounds: [],
    playedOpponentIds: [],
  };
}

export function getTournamentOpponent(bracket: TournamentBracket): OpponentProfile | null {
  const fixtures = bracket.stage === 'regular'
    ? bracket.regularSchedule[bracket.regularWeek] ?? []
    : bracket.playoffRounds[bracket.playoffRound] ?? [];
  const fixture = fixtures.find((match) => match.a === 'player' || match.b === 'player');
  const opponentId = fixture ? (fixture.a === 'player' ? fixture.b : fixture.a) : null;
  return bracket.opponents.find((opponent) => opponent.id === opponentId) ?? null;
}

function simulatedScore(a: OpponentProfile, b: OpponentProfile): { winner: string; scoreA: number; scoreB: number } {
  const tier = (opponent: OpponentProfile) => opponent.difficulty === 'pro' ? 2 : opponent.difficulty === 'competitive' ? 1 : 0;
  const chanceA = Math.max(0.34, Math.min(0.66, 0.5 + (tier(a) - tier(b)) * 0.09 + (Math.random() - 0.5) * 0.16));
  const aWins = Math.random() < chanceA;
  const winnerScore = 11 + Math.floor(Math.random() * 5);
  const loserScore = 5 + Math.floor(Math.random() * 6);
  return { winner: aWins ? a.id : b.id, scoreA: aWins ? winnerScore : loserScore, scoreB: aWins ? loserScore : winnerScore };
}

function recordResult(bracket: TournamentBracket, aId: string, bId: string, winnerId: string, scoreA: number, scoreB: number) {
  const a = bracket.standings.find((team) => team.id === aId);
  const b = bracket.standings.find((team) => team.id === bId);
  if (!a || !b) return;
  a.played++;
  b.played++;
  a.pointsFor += scoreA;
  a.pointsAgainst += scoreB;
  b.pointsFor += scoreB;
  b.pointsAgainst += scoreA;
  if (winnerId === aId) { a.wins++; b.losses++; } else { b.wins++; a.losses++; }
}

function playoffSeeds(bracket: TournamentBracket): string[] {
  return [...bracket.standings]
    .sort((a, b) => b.wins - a.wins || (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst) || b.pointsFor - a.pointsFor)
    .slice(0, 8)
    .map((team) => team.id);
}

export function completeTournamentMatch(bracket: TournamentBracket, opponentId: string, playerWon: boolean, playerScore: number, opponentScore: number): TournamentBracket {
  const next: TournamentBracket = structuredClone(bracket);
  next.playedOpponentIds = [...next.playedOpponentIds, opponentId];

  if (next.stage === 'regular') {
    const fixtures = next.regularSchedule[next.regularWeek] ?? [];
    for (const fixture of fixtures) {
      if (fixture.a === 'player' || fixture.b === 'player') {
        const opponent = fixture.a === 'player' ? fixture.b : fixture.a;
        recordResult(next, 'player', opponent, playerWon ? 'player' : opponent, playerWon ? playerScore : opponentScore, playerWon ? opponentScore : playerScore);
      } else {
        const a = next.opponents.find((item) => item.id === fixture.a)!;
        const b = next.opponents.find((item) => item.id === fixture.b)!;
        const result = simulatedScore(a, b);
        recordResult(next, fixture.a, fixture.b, result.winner, result.scoreA, result.scoreB);
      }
    }
    next.regularWeek++;
    if (next.regularWeek >= next.regularSchedule.length) {
      const seeds = playoffSeeds(next);
      if (!seeds.includes('player')) {
        next.stage = 'eliminated';
        next.active = false;
      } else {
        next.stage = 'playoffs';
        next.playoffRound = 0;
        next.playoffRounds = [[
          { a: seeds[0], b: seeds[7], winner: null },
          { a: seeds[3], b: seeds[4], winner: null },
          { a: seeds[1], b: seeds[6], winner: null },
          { a: seeds[2], b: seeds[5], winner: null },
        ]];
      }
    }
    return next;
  }

  if (next.stage !== 'playoffs') return next;
  const fixtures = next.playoffRounds[next.playoffRound];
  for (const fixture of fixtures) {
    if (fixture.a === 'player' || fixture.b === 'player') {
      const opponent = fixture.a === 'player' ? fixture.b : fixture.a;
      fixture.winner = playerWon ? 'player' : opponent;
      // Playoff results do not alter the regular-season standings.
    } else {
      const a = next.opponents.find((item) => item.id === fixture.a)!;
      const b = next.opponents.find((item) => item.id === fixture.b)!;
      const result = simulatedScore(a, b);
      fixture.winner = result.winner;
      recordResult(next, fixture.a, fixture.b, result.winner, result.scoreA, result.scoreB);
    }
  }

  if (!playerWon) {
    next.stage = 'eliminated';
    next.active = false;
  } else if (next.playoffRound === 2) {
    next.stage = 'champion';
    next.active = false;
    next.champion = true;
  } else {
    const winners = fixtures.map((fixture) => fixture.winner!);
    const nextRound = [
      { a: winners[0], b: winners[1], winner: null },
      { a: winners[2], b: winners[3], winner: null },
    ];
    next.playoffRounds.push(nextRound);
    next.playoffRound++;
  }
  return next;
}

export function getDefaultSave(): PlayerSave {
  return {
    cash: 120,
    ownedPaddleIds: ['slk-evo-control'],
    equippedPaddleId: 'slk-evo-control',
    wins: 0,
    losses: 0,
    tournamentsWon: 0,
    streak: 0,
    bestStreak: 0,
    muted: false,
    hitSoundEnabled: true,
    playerGuideEnabled: true,
    opponentGuideEnabled: true,
    courtMap: 'courtside',
    tournament: null,
  };
}

export function loadSave(): PlayerSave {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultSave();
    const parsed = JSON.parse(raw) as Partial<PlayerSave>;
    const defaults = getDefaultSave();
    const tournament = parsed.tournament
      ? ('stage' in parsed.tournament
          ? parsed.tournament
          : createTournamentBracket())
      : null;
    const savedTournament = tournament ? (() => {
      const nameById = new Map<string, string>();
      const opponents = tournament.opponents.map((opponent, index) => {
        const name = CHARACTER_NAMES[index % CHARACTER_NAMES.length];
        nameById.set(opponent.id, name);
        return { ...opponent, name };
      });
      return {
        ...tournament,
        opponents,
        standings: tournament.standings.map((standing) => ({
          ...standing,
          name: standing.id === 'player' ? standing.name : nameById.get(standing.id) ?? standing.name,
        })),
      };
    })() : null;
    return {
      ...defaults,
      ...parsed,
      ownedPaddleIds: Array.isArray(parsed.ownedPaddleIds) && parsed.ownedPaddleIds.length > 0
        ? Array.from(new Set(['slk-evo-control', ...parsed.ownedPaddleIds]))
        : defaults.ownedPaddleIds,
      equippedPaddleId: parsed.equippedPaddleId || defaults.equippedPaddleId,
      playerGuideEnabled: parsed.playerGuideEnabled !== false,
      opponentGuideEnabled: parsed.opponentGuideEnabled !== false,
      courtMap: parsed.courtMap === 'vice_city' || parsed.courtMap === 'block_party' ? parsed.courtMap : defaults.courtMap,
      tournament: savedTournament,
    };
  } catch {
    return getDefaultSave();
  }
}

export function writeSave(save: PlayerSave): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // ignore storage quota errors
  }
}
