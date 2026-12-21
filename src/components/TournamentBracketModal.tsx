import { Trophy, X } from 'lucide-react';
import type { OpponentProfile, TournamentBracket } from '../game/types';

interface TournamentBracketModalProps {
  bracket: TournamentBracket;
  nextOpponent: OpponentProfile | null;
  tournamentsWon: number;
  cash: number;
  onPlayRound: () => void;
  onResetBracket: () => void;
  onOpenShop: () => void;
  onClose: () => void;
}

const PLAYOFF_ROUNDS = ['Quarterfinals', 'Semifinals', 'Championship'];

export function TournamentBracketModal({
  bracket,
  nextOpponent,
  tournamentsWon,
  cash,
  onPlayRound,
  onResetBracket,
  onOpenShop,
  onClose,
}: TournamentBracketModalProps) {
  const isFinished = bracket.stage === 'champion' || bracket.stage === 'eliminated';
  const standings = [...bracket.standings].sort(
    (a, b) => b.wins - a.wins || (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst) || b.pointsFor - a.pointsFor,
  );
  const playerRank = standings.findIndex((team) => team.id === 'player') + 1;
  const stageLabel = bracket.stage === 'regular'
    ? `Regular season · Game ${Math.min(bracket.regularWeek + 1, bracket.regularSchedule.length)} of ${bracket.regularSchedule.length}`
    : bracket.stage === 'playoffs'
      ? `Playoffs · ${PLAYOFF_ROUNDS[bracket.playoffRound]}`
      : bracket.stage === 'champion' ? 'Season complete · Champions' : 'Season complete · Eliminated';
  const nameFor = (id: string) => id === 'player' ? 'You' : bracket.opponents.find((opponent) => opponent.id === id)?.name ?? 'TBD';
  const currentPlayoffGames = bracket.playoffRounds[bracket.playoffRound] ?? [];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#071019]/82 p-3 sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/12 bg-[#0f1d2c] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-white sm:text-3xl">Courtline League</h2>
            <p className="mt-1 text-xs text-slate-300">Season {bracket.season} · {stageLabel} · {tournamentsWon} titles · ${cash}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close League">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-4 sm:p-6 lg:grid-cols-[1.15fr_0.85fr]">
          <section>
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h3 className="font-display text-xl font-bold text-white">League table</h3>
                <p className="mt-1 text-xs text-slate-400">Top eight reach the playoffs. Point difference breaks ties.</p>
              </div>
              <span className="text-xs font-semibold text-[#d9f22b]">You · #{playerRank}</span>
            </div>
            <div className="overflow-hidden rounded-lg border border-white/10">
              <div className="grid grid-cols-[28px_1fr_52px_46px_54px] gap-2 bg-[#142537] px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span>#</span><span>Player</span><span className="text-center">Record</span><span className="text-center">Pld</span><span className="text-right">Diff</span>
              </div>
              <div className="divide-y divide-white/5">
                {standings.map((team, index) => {
                  const player = team.id === 'player';
                  const diff = team.pointsFor - team.pointsAgainst;
                  return (
                    <div key={team.id} className={`grid grid-cols-[28px_1fr_52px_46px_54px] items-center gap-2 px-3 py-2 text-xs ${player ? 'bg-[#d9f22b]/10 text-white' : 'text-slate-300'} ${index === 7 ? 'border-b-2 border-[#d9f22b]/50' : ''}`}>
                      <span className={index < 8 ? 'font-bold text-[#d9f22b]' : 'text-slate-500'}>{index + 1}</span>
                      <span className="truncate font-semibold">{team.name}{player && <span className="ml-1.5 text-[9px] uppercase tracking-wider text-[#d9f22b]">You</span>}</span>
                      <span className="text-center tabular-nums">{team.wins}-{team.losses}</span>
                      <span className="text-center tabular-nums text-slate-400">{team.played}</span>
                      <span className={`text-right tabular-nums ${diff > 0 ? 'text-emerald-300' : diff < 0 ? 'text-rose-300' : 'text-slate-500'}`}>{diff > 0 ? '+' : ''}{diff}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-lg border border-white/10 bg-[#0b1622] p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#d9f22b]">Next up</div>
              {nextOpponent && bracket.active ? (
                <>
                  <div className="mt-2 font-display text-2xl font-bold text-white">{nextOpponent.name}</div>
                  <div className="mt-1 text-xs text-slate-400">{nextOpponent.title} · {nextOpponent.style} · {nextOpponent.rating}</div>
                  <button onClick={onPlayRound} className="mt-4 w-full rounded-lg bg-[#d9f22b] py-3 text-sm font-bold text-[#0b1622] transition-colors hover:bg-[#e5fb55]">
                    {bracket.stage === 'regular' ? `Play Game ${bracket.regularWeek + 1}` : `Play ${PLAYOFF_ROUNDS[bracket.playoffRound]}`}
                  </button>
                </>
              ) : (
                <div className="mt-2 text-sm font-semibold text-white">{bracket.stage === 'champion' ? 'Season won.' : bracket.stage === 'eliminated' ? 'Season over.' : 'Schedule complete.'}</div>
              )}
            </section>

            {bracket.stage === 'playoffs' && (
              <section className="rounded-lg border border-white/10 bg-[#0b1622] p-4">
                <div className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{PLAYOFF_ROUNDS[bracket.playoffRound]}</div>
                <div className="space-y-2">
                  {currentPlayoffGames.map((fixture, index) => (
                    <div key={`${fixture.a}-${fixture.b}-${index}`} className={`flex items-center justify-between rounded-md px-3 py-2 text-xs ${fixture.a === 'player' || fixture.b === 'player' ? 'border border-[#d9f22b]/40 bg-[#d9f22b]/10 text-white' : 'bg-white/5 text-slate-300'}`}>
                      <span className="truncate">{nameFor(fixture.a)} <span className="text-slate-600">vs</span> {nameFor(fixture.b)}</span>
                      <span className="ml-2 shrink-0 font-bold text-[#d9f22b]">{fixture.winner ? `W · ${nameFor(fixture.winner)}` : 'UP NEXT'}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {bracket.stage === 'champion' && (
              <div className="flex items-center gap-3 rounded-lg border border-amber-400/40 bg-amber-500/10 p-4 text-amber-200">
                <Trophy className="h-8 w-8 shrink-0 text-amber-300" />
                <div><div className="font-display text-xl font-bold">League Champion</div><div className="text-xs text-amber-100/75">You survived the season and won the final.</div></div>
              </div>
            )}
            {bracket.stage === 'eliminated' && <p className="rounded-lg bg-white/5 p-4 text-sm text-slate-300">A new season brings a new schedule and a different playoff field.</p>}
          </aside>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#0b1622] px-5 py-4 sm:px-6">
          <span className="text-xs text-slate-400">17 players · 10 league games · top 8 make playoffs</span>
          <div className="flex gap-2">
            <button onClick={onOpenShop} className="rounded-lg bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/18">Paddle shop</button>
            {isFinished && <button onClick={onResetBracket} className="rounded-lg bg-[#d9f22b] px-4 py-2.5 text-xs font-bold text-[#0b1622] hover:bg-[#e5fb55]">Start new season</button>}
          </div>
        </footer>
      </div>
    </div>
  );
}
