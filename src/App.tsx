import { Check, Clipboard, Flag, Mic, MicOff, Music, Pause, Play, Settings, ShoppingBag, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PaddleShopModal } from './components/PaddleShopModal';
import { TournamentBracketModal } from './components/TournamentBracketModal';
import { audio } from './game/audio';
import { commentator } from './game/commentator';
import { PickleballEngine } from './game/engine';
import { getPaddleById } from './game/paddles';
import { getMultiplayerServerUrl, MultiplayerConnection, type MultiplayerMessage, type MultiplayerStatus } from './game/multiplayerClient';
import {
  createTournamentBracket,
  completeTournamentMatch,
  getClassicOpponent,
  getTournamentOpponent,
  loadSave,
  TOUR_OPPONENTS,
  writeSave,
} from './game/storage';
import type {
  CourtMap,
  Difficulty,
  GameMode,
  MatchHudState,
  OpponentProfile,
  PaddleSpec,
  PlayerSave,
  ServerSide,
} from './game/types';

function getOpponentTakeaway(style: string): string {
  if (style.includes('Dinker')) return 'Take the net after your third shot; keep the dinks low.';
  if (style.includes('Topspin')) return 'Block deep drives through the middle and reset the rally.';
  if (style.includes('Angles')) return 'Recover to center early; the next ball often goes crosscourt.';
  if (style.includes('Counters')) return 'Move them first. Speed up only when the ball sits high.';
  if (style.includes('All-Court')) return 'Change pace and aim behind them when they press forward.';
  if (style.includes('Lobs')) return 'When you crowd the kitchen, stay ready to turn and chase.';
  return 'Stay patient in the dink exchange and attack the first short ball.';
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PickleballEngine | null>(null);
  const multiplayerRef = useRef<MultiplayerConnection | null>(null);
  const [multiplayerOpen, setMultiplayerOpen] = useState(false);
  const [playerName, setPlayerName] = useState('Player');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  const [roomRole, setRoomRole] = useState<'host' | 'guest' | null>(null);
  const roomRoleRef = useRef<'host' | 'guest' | null>(null);
  const [roomPeer, setRoomPeer] = useState('');
  const [networkStatus, setNetworkStatus] = useState<MultiplayerStatus>('disconnected');
  const [networkError, setNetworkError] = useState('');

  const [save, setSave] = useState<PlayerSave>(() => loadSave());
  const saveRef = useRef(save);
  saveRef.current = save;

  const [difficulty, setDifficulty] = useState<Difficulty>('club');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [matchPanelOpen, setMatchPanelOpen] = useState(false);
  const [showSideGoal, setShowSideGoal] = useState(true);
  const [showControls, setShowControls] = useState(true);
  const [hud, setHud] = useState<MatchHudState>(() => {
    const initial = loadSave();
    return {
      screen: 'menu',
      mode: 'classic',
      localSide: 'player',
      practiceMode: false,
      difficulty: 'club',
      opponent: getClassicOpponent('club'),
      playerScore: 0,
      aiScore: 0,
      server: 'player',
      serveCourt: 'right',
      phase: 'pre_serve',
      targetScore: 11,
      bounceRuleHint: 'Underhand Serve · Right (Deuce) Box',
      rallyCount: 0,
      lastCallout: '',
      lastCalloutType: 'info',
      commentary: null,
      refereeCall: null,
      challengesLeft: 2,
      activeReview: null,
      lastShotSpeedMph: 0,
      lastShotType: '',
      lastShotQuality: '',
      skillChallenge: { id: 'dinks', title: 'Win the soft game', metric: 'dinks', target: 3, progress: 0, completed: false, reward: 60 },
      isServingNow: false,
      playerInKitchen: false,
      chargeRatio: 0,
      swingWindowActive: false,
      matchWinner: null,
      matchReward: null,
      matchStats: {
        winners: 0,
        aces: 0,
        dinks: 0,
        kitchenFaults: 0,
        unforcedErrors: 0,
        longestRally: 0,
        durationSec: 0,
      },
      cash: initial.cash,
      equippedPaddleId: initial.equippedPaddleId,
      paused: false,
    };
  });

  const updateSave = useCallback((updater: (prev: PlayerSave) => PlayerSave) => {
    setSave((prev) => {
      const next = updater(prev);
      writeSave(next);
      return next;
    });
  }, []);

  const startOnlineMatch = useCallback((message: MultiplayerMessage) => {
    if (message.type !== 'match-started') return;
    const role = roomRoleRef.current ?? roomRole ?? 'host';
    const hostName = String(message.hostName ?? 'Player 1');
    const guestName = String(message.guestName ?? 'Player 2');
    const opponentName = role === 'host' ? guestName : hostName;
    const opponent: OpponentProfile = {
      ...getClassicOpponent('club'), id: `friend-${opponentName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: opponentName, title: 'Friend', style: 'All-Court', rating: 'FRIEND',
    };
    const map = message.courtMap === 'vice_city' || message.courtMap === 'block_party' ? message.courtMap : 'courtside';
    engineRef.current?.setCourtMap(map);
    engineRef.current?.configureMultiplayer(role, (packet) => multiplayerRef.current?.send(packet as import('./game/multiplayerClient').MultiplayerMessage));
    engineRef.current?.startMatch({ mode: 'multiplayer', difficulty: 'club', opponent, targetScore: 11 });
    setMultiplayerOpen(false);
  }, [roomRole]);

  const connectMultiplayer = (intent: 'create' | 'join') => {
    multiplayerRef.current?.close();
    const connection = new MultiplayerConnection();
    multiplayerRef.current = connection;
    setNetworkError('');
    setNetworkStatus('connecting');
    connection.connect(getMultiplayerServerUrl(), (message) => {
      if (message.type === 'error') setNetworkError(String(message.message ?? 'Could not connect to room.'));
      if (message.type === 'room-created' || message.type === 'room-joined') {
        setRoomCode(String(message.code ?? ''));
        const role = message.type === 'room-created' ? 'host' : 'guest';
        roomRoleRef.current = role;
        setRoomRole(role);
        setRoomPeer(message.type === 'room-created' ? '' : String(message.hostName ?? 'Host'));
      }
      if (message.type === 'player-joined') setRoomPeer(String(message.guestName ?? 'Friend'));
      if (message.type === 'player-left' || message.type === 'player-disconnected') setRoomPeer('');
      if (message.type === 'match-started') startOnlineMatch(message);
      if (message.type === 'remote-action' && message.action && typeof message.action === 'object') {
        engineRef.current?.applyRemoteAction(message.action as import('./game/types').MultiplayerAction);
      }
      if (message.type === 'snapshot' && message.state && typeof message.state === 'object') {
        engineRef.current?.applyNetworkSnapshot(message.state as import('./game/types').MultiplayerSnapshot);
      }
    }, (status) => setNetworkStatus(status));
    if (intent === 'create') connection.send({ type: 'create-room', name: playerName });
    else connection.send({ type: 'join-room', code: roomCodeInput, name: playerName });
  };

  const leaveMultiplayerRoom = () => {
    multiplayerRef.current?.send({ type: 'leave-room' });
    multiplayerRef.current?.close();
    multiplayerRef.current = null;
    engineRef.current?.configureMultiplayer('offline');
    setRoomCode(''); roomRoleRef.current = null; setRoomRole(null); setRoomPeer(''); setNetworkError(''); setNetworkStatus('disconnected');
  };

  const copyRoomCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
    } catch {
      const input = document.createElement('textarea');
      input.value = roomCode;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      if (!copied) {
        setNetworkError('Copy was blocked. Select the room code and copy it manually.');
        return;
      }
    }
    setRoomCodeCopied(true);
    window.setTimeout(() => setRoomCodeCopied(false), 1800);
  };
  useEffect(() => () => multiplayerRef.current?.close(), []);

  useEffect(() => {
    if (!mountRef.current) return;
    audio.setMuted(saveRef.current.muted);
    audio.setMusicMuted(Boolean(saveRef.current.musicMuted));
    audio.setHitSoundEnabled(saveRef.current.hitSoundEnabled !== false);
    commentator.setMasterMuted(saveRef.current.muted);
    commentator.setMuted(Boolean(saveRef.current.commentatorMuted));
    commentator.setVolume(saveRef.current.commentatorVolume ?? 0.46);

    const engine = new PickleballEngine(
      mountRef.current,
      getClassicOpponent('club'),
      saveRef.current.equippedPaddleId,
      saveRef.current.cash,
      (nextHud) => setHud(nextHud),
      (info: {
        winner: ServerSide;
        mode: GameMode;
        practiceMode: boolean;
        difficulty: Difficulty;
        opponent: OpponentProfile;
        playerScore: number;
        aiScore: number;
        stats: MatchHudState['matchStats'];
        challengeComplete: boolean;
      }) => {
        const current = saveRef.current;
        const won = info.winner === 'player';
        if (info.mode === 'multiplayer') {
          return { total: 0, base: 0, rallyBonus: 0, streakBonus: 0, tournamentBonus: 0, challengeBonus: 0 };
        }
        if (info.practiceMode) {
          return { total: 0, base: 0, rallyBonus: 0, streakBonus: 0, tournamentBonus: 0, challengeBonus: 0 };
        }

        let base = 0;
        let tournamentBonus = 0;
        if (info.mode === 'classic') {
          if (won) {
            base = info.difficulty === 'club' ? 75 : info.difficulty === 'competitive' ? 140 : 240;
          } else {
            base = 25;
          }
        } else {
          // Tournament rewards
          if (won) {
            const bracket = current.tournament;
            base = bracket?.stage === 'regular' ? 85 : bracket?.playoffRound === 0 ? 150 : bracket?.playoffRound === 1 ? 280 : 600;
            if (bracket?.stage === 'playoffs' && bracket.playoffRound === 2) tournamentBonus = 250;
          } else {
            base = current.tournament?.stage === 'regular' ? 35 : 50;
          }
        }
        const rallyBonus = Math.min(80, info.stats.winners * 12 + info.stats.aces * 18 + Math.floor(info.stats.longestRally / 3) * 8);
        const challengeBonus = info.challengeComplete ? 60 : 0;
        const newStreak = won ? current.streak + 1 : 0;
        const streakBonus = won && newStreak >= 2 ? Math.min(100, (newStreak - 1) * 20) : 0;
        const total = base + rallyBonus + streakBonus + tournamentBonus + challengeBonus;

        const nextCash = current.cash + total;
        engine.setCash(nextCash);

        updateSave((prev) => {
          let nextTournament = prev.tournament;
          let nextTrophies = prev.tournamentsWon;

            if (info.mode === 'tournament' && prev.tournament) {
              nextTournament = completeTournamentMatch(prev.tournament, info.opponent.id, won, info.playerScore, info.aiScore);
              if (nextTournament.champion) nextTrophies++;
          }

          return {
            ...prev,
            cash: nextCash,
            wins: prev.wins + (won ? 1 : 0),
            losses: prev.losses + (won ? 0 : 1),
            streak: newStreak,
            bestStreak: Math.max(prev.bestStreak, newStreak),
            tournamentsWon: nextTrophies,
            tournament: nextTournament,
          };
        });

        return { total, base, rallyBonus, streakBonus, tournamentBonus, challengeBonus };
      }
    );

    engine.setCourtMap(saveRef.current.courtMap ?? 'courtside');
    engine.setCircleGuides(
      saveRef.current.playerGuideEnabled !== false,
      saveRef.current.opponentGuideEnabled !== false,
    );

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [updateSave]);

  const handlePlayClassic = (diff: Difficulty = difficulty) => {
    const opp = getClassicOpponent(diff);
    engineRef.current?.startMatch({
      mode: 'classic',
      difficulty: diff,
      opponent: opp,
      targetScore: 11,
    });
  };

  const handlePractice = () => {
    engineRef.current?.startMatch({
      mode: 'classic',
      difficulty,
      opponent: getClassicOpponent(difficulty),
      targetScore: 5,
      practiceMode: true,
    });
  };

  const handlePlayNextClassic = () => {
    const candidates = TOUR_OPPONENTS.filter((opponent) => opponent.difficulty === hud.difficulty && opponent.id !== hud.opponent.id);
    const opponent = candidates[Math.floor(Math.random() * candidates.length)] ?? getClassicOpponent(hud.difficulty);
    engineRef.current?.startMatch({ mode: 'classic', difficulty: hud.difficulty, opponent, targetScore: 11 });
  };

  const handleSelectCourtMap = (map: CourtMap) => {
    engineRef.current?.setCourtMap(map);
    updateSave((prev) => ({ ...prev, courtMap: map }));
  };

  const handleOpenTournament = () => {
    if (!save.tournament) {
      const fresh = createTournamentBracket();
      updateSave((prev) => ({ ...prev, tournament: fresh }));
    }
    engineRef.current?.setScreen('bracket');
  };

  const handleResetTournament = () => {
    const fresh = createTournamentBracket((save.tournament?.season ?? 0) + 1);
    updateSave((prev) => ({ ...prev, tournament: fresh }));
  };

  const handlePlayTournamentRound = () => {
    const active = save.tournament ?? createTournamentBracket();
    const opp = getTournamentOpponent(active);
    if (!opp) return;
    engineRef.current?.startMatch({
      mode: 'tournament',
      difficulty: opp.difficulty,
      opponent: opp,
      targetScore: 11,
    });
  };

  const handleOpenShop = () => {
    engineRef.current?.setScreen('shop');
  };

  const handleBuyPaddle = (paddle: PaddleSpec) => {
    if (save.cash < paddle.price || save.ownedPaddleIds.includes(paddle.id)) return;
    audio.unlock();
    audio.playPurchase();
    const nextCash = save.cash - paddle.price;
    updateSave((prev) => ({
      ...prev,
      cash: nextCash,
      ownedPaddleIds: [...prev.ownedPaddleIds, paddle.id],
      equippedPaddleId: paddle.id,
    }));
    engineRef.current?.setCash(nextCash);
    engineRef.current?.setEquippedPaddle(paddle.id);
  };

  const handleEquipPaddle = (paddleId: string) => {
    if (!save.ownedPaddleIds.includes(paddleId)) return;
    updateSave((prev) => ({ ...prev, equippedPaddleId: paddleId }));
    engineRef.current?.setEquippedPaddle(paddleId);
  };

  const handleToggleMute = () => {
    const next = !save.muted;
    audio.setMuted(next);
    commentator.setMasterMuted(next);
    updateSave((prev) => ({ ...prev, muted: next }));
  };

  const handleToggleMusic = () => {
    audio.unlock();
    const next = !save.musicMuted;
    audio.setMusicMuted(next);
    updateSave((prev) => ({ ...prev, musicMuted: next }));
  };

  const handleToggleHitSound = () => {
    const next = save.hitSoundEnabled === false;
    audio.setHitSoundEnabled(next);
    updateSave((prev) => ({ ...prev, hitSoundEnabled: next }));
  };

  const handleTogglePlayerGuide = () => {
    const next = save.playerGuideEnabled === false;
    engineRef.current?.setCircleGuides(next, save.opponentGuideEnabled !== false);
    updateSave((prev) => ({ ...prev, playerGuideEnabled: next }));
  };

  const handleToggleOpponentGuide = () => {
    const next = save.opponentGuideEnabled === false;
    engineRef.current?.setCircleGuides(save.playerGuideEnabled !== false, next);
    updateSave((prev) => ({ ...prev, opponentGuideEnabled: next }));
  };

  const handleOpenSettings = () => {
    if (hud.screen === 'playing' && !hud.paused) engineRef.current?.togglePause();
    setSettingsOpen(true);
  };

  const handleCloseSettings = () => {
    setSettingsOpen(false);
    if (hud.screen === 'playing' && hud.paused) engineRef.current?.togglePause();
  };

  const handleToggleCommentator = () => {
    audio.unlock();
    const next = !save.commentatorMuted;
    commentator.setMuted(next);
    updateSave((prev) => ({ ...prev, commentatorMuted: next }));
  };

  const handleVoiceVolumeChange = (vol: number) => {
    commentator.setVolume(vol);
    updateSave((prev) => ({ ...prev, commentatorVolume: vol }));
  };

  const equippedPaddle = getPaddleById(save.equippedPaddleId);
  const currentBracket = save.tournament ?? createTournamentBracket();
  const nextTourOpponent = getTournamentOpponent(currentBracket);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b1622]">
      {/* Isolated WebGL Viewport Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* MENU OVERLAY (floats cleanly over live sunlit championship court) */}
      {hud.screen === 'menu' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 pointer-events-none bg-gradient-to-t from-[#071019]/82 via-[#071019]/22 to-[#071019]/42">
          {/* Top Bar */}
          <div className="flex items-center justify-between pointer-events-auto">
            <div className="font-display text-2xl font-extrabold tracking-wider text-white">
              COURTLINE
            </div>
            <div className="flex items-center gap-5 text-sm">
              <div className="flex items-center gap-2 text-slate-100 tabular-nums font-semibold">
                <span className="text-[#d9f22b]">${save.cash.toLocaleString()}</span>
                <span className="text-white/30">·</span>
                <span>{save.wins}W–{save.losses}L</span>
                {save.tournamentsWon > 0 && (
                  <>
                    <span className="text-white/30">·</span>
                    <span className="text-amber-300">{save.tournamentsWon} Title{save.tournamentsWon > 1 ? 's' : ''}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleToggleCommentator}
                  className={`p-2 rounded-lg border transition-colors ${
                    save.commentatorMuted
                      ? 'bg-[#0b1622]/75 text-slate-400 border-white/10 hover:text-white'
                      : 'bg-[#0b1622]/75 hover:bg-[#0b1622] text-[#d9f22b] border-[#d9f22b]/35'
                  }`}
                  aria-label={save.commentatorMuted ? 'Turn on commentator' : 'Mute commentator'}
                  title={save.commentatorMuted ? 'Commentator Off' : 'Commentator On'}
                >
                  {save.commentatorMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  onClick={handleToggleMusic}
                  className={`p-2 rounded-lg border transition-colors ${
                    save.musicMuted
                      ? 'bg-[#0b1622]/75 text-slate-400 border-white/10 hover:text-white'
                      : 'bg-[#0b1622]/75 hover:bg-[#0b1622] text-[#d9f22b] border-[#d9f22b]/35'
                  }`}
                  aria-label={save.musicMuted ? 'Unmute music' : 'Mute music'}
                  title={save.musicMuted ? 'Music Off' : 'Music On'}
                >
                  <Music className="w-4 h-4" />
                </button>
                <button
                  onClick={handleToggleMute}
                  className="p-2 rounded-lg bg-[#0b1622]/75 hover:bg-[#0b1622] text-white border border-white/15 transition-colors"
                  aria-label={save.muted ? 'Unmute audio' : 'Mute audio'}
                  title={save.muted ? 'Sound Off' : 'Sound On'}
                >
                  {save.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  onClick={handleOpenSettings}
                  className="p-2 rounded-lg bg-[#0b1622]/75 hover:bg-[#0b1622] text-white border border-white/15 transition-colors"
                  aria-label="Settings"
                  title="Settings"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Main Title & Actions */}
          <div className="max-w-xl pointer-events-auto space-y-6">
            <div>
              <p className="text-xs font-semibold text-[#d9f22b] tracking-wide mb-2">
                PICKLEBALL · 3D
              </p>
              <h1 className="font-display text-6xl sm:text-7xl font-extrabold text-white leading-[0.92] tracking-tight">
                Own the court.
              </h1>
              <p className="text-sm sm:text-base text-slate-200 mt-3 max-w-md leading-relaxed">
                Read the game. Find your shot. Take the point.
              </p>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#0b1622]/75 p-1 w-fit">
              <span className="px-2 text-[10px] font-bold tracking-widest text-slate-400">COURT</span>
              {([
                ['courtside', 'Courtside'],
                ['vice_city', 'Vice City'],
                ['block_party', 'Block Party'],
              ] as Array<[CourtMap, string]>).map(([map, label]) => (
                <button
                  key={map}
                  onClick={() => handleSelectCourtMap(map)}
                  className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    (save.courtMap ?? 'courtside') === map ? 'bg-white text-[#0b1622]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Difficulty selector for Classic Quick Play */}
            <div className="flex items-center gap-1.5 bg-[#0b1622]/75 border border-white/12 p-1 rounded-lg w-fit">
              {(['club', 'competitive', 'pro'] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  onClick={() => setDifficulty(d)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                    difficulty === d
                      ? 'bg-white text-[#0b1622]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            {/* Primary CTA Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => handlePlayClassic(difficulty)}
                className="px-7 py-3.5 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm flex items-center gap-2 transition-colors shadow-lg whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                onClick={handleOpenTournament}
                className="px-6 py-3.5 rounded-lg bg-[#0f2236]/92 hover:bg-[#17324e] text-white border border-white/20 font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Trophy className="w-4 h-4 text-amber-300" />
                Tournament
              </button>
              <button
                onClick={() => setMultiplayerOpen(true)}
                className="px-6 py-3.5 rounded-lg bg-[#0f2236]/92 hover:bg-[#17324e] text-white border border-[#d9f22b]/40 font-semibold text-sm transition-colors whitespace-nowrap"
              >
                Play a Friend
              </button>
              <button
                onClick={handleOpenShop}
                className="px-5 py-3.5 rounded-lg bg-[#0f2236]/92 hover:bg-[#17324e] text-white border border-white/20 font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4 text-sky-300" />
                Shop
              </button>
            </div>
            <button onClick={handlePractice} className="w-fit rounded-md px-1 py-1 text-xs font-medium text-slate-300 transition-colors hover:text-[#d9f22b]">
              Practice · first to 5, no record
            </button>

            <div className="text-xs text-slate-300">
              <span>WASD move / Space drive / E dink / Q lob / F slice</span>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY HUD (Broadcast Minimal, Zero Obstruction) */}
      {hud.screen === 'playing' && (
        <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-5">
          {/* Top Row */}
          <div className="flex items-start justify-between gap-4">
            {/* Broadcast Scoreboard */}
            <div className="bg-[#0b1622]/88 border border-white/15 rounded-lg overflow-hidden shadow-lg min-w-[218px]">
              <div className="px-3 py-1 bg-[#142537] text-[11px] font-semibold text-slate-300 flex items-center justify-between gap-4">
                <span>{hud.practiceMode ? 'PRACTICE' : hud.mode === 'tournament' ? 'TOURNAMENT' : hud.mode === 'multiplayer' ? 'ONLINE 1V1' : 'CLASSIC'}</span>
                <span className="tabular-nums text-white/70">TO {hud.targetScore}</span>
              </div>
              <div className="divide-y divide-white/10">
                <div className="px-3 py-1.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        hud.server === 'player' ? 'bg-[#d9f22b]' : 'bg-transparent'
                      }`}
                    />
                    <span className="text-xs font-bold text-white truncate">YOU</span>
                  </div>
                  <span className="font-display text-2xl font-extrabold text-white tabular-nums leading-none">
                    {hud.playerScore}
                  </span>
                </div>
                <div className="px-3 py-1.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        hud.server === 'ai' ? 'bg-[#d9f22b]' : 'bg-transparent'
                      }`}
                    />
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {hud.opponent.name.toUpperCase()}
                    </span>
                  </div>
                  <span className="font-display text-2xl font-extrabold text-slate-200 tabular-nums leading-none">
                    {hud.aiScore}
                  </span>
                </div>
              </div>
            </div>

            {/* Center Rule / Callout Strip */}
            <div className="flex flex-col items-center gap-1.5 max-w-md text-center">
              {hud.bounceRuleHint && (
                <div className="px-3.5 py-1 rounded-md bg-[#0b1622]/82 border border-white/12 text-xs font-semibold text-slate-100 whitespace-nowrap">
                  {hud.bounceRuleHint}
                </div>
              )}
              {hud.lastCallout && (
                <div
                  className={`px-4 py-1.5 rounded-md text-xs sm:text-sm font-bold shadow-md ${
                    hud.lastCalloutType === 'fault'
                      ? 'bg-rose-950/90 text-rose-200 border border-rose-500/40'
                      : hud.lastCalloutType === 'winner'
                      ? 'bg-emerald-950/90 text-emerald-200 border border-emerald-400/50'
                      : hud.lastCalloutType === 'sideout'
                      ? 'bg-amber-950/90 text-amber-200 border border-amber-400/40'
                      : 'bg-[#0b1622]/85 text-[#d9f22b] border border-[#d9f22b]/35'
                  }`}
                >
                  {hud.lastCallout}
                </div>
              )}
              {hud.refereeCall && !hud.activeReview?.active && (
                <div
                  key={hud.refereeCall.id}
                  className="flex items-center gap-2 pointer-events-auto"
                >
                  <div
                    className={`px-3.5 py-1 rounded-md border text-[11px] sm:text-xs font-bold flex items-center gap-2 shadow-md ${
                      hud.refereeCall.signal === 'out' || hud.refereeCall.signal === 'kitchen'
                        ? 'bg-[#240f15]/94 border-rose-400/55 text-rose-100'
                        : hud.refereeCall.signal === 'in'
                        ? 'bg-[#0b231b]/94 border-emerald-400/55 text-emerald-100'
                        : 'bg-[#1a180a]/94 border-amber-300/55 text-amber-100'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" />
                    <span className="uppercase tracking-wide">REF: {hud.refereeCall.label}</span>
                    <span className="text-white/30">·</span>
                    <span className="font-medium text-white/85">{hud.refereeCall.detail}</span>
                  </div>
                  {hud.refereeCall.challengeable && hud.challengesLeft > 0 && (
                    <button
                      onClick={() => engineRef.current?.requestChallenge()}
                      className="px-3.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-[#0b1622] text-[11px] sm:text-xs font-extrabold tracking-wide uppercase shadow-lg transition-colors cursor-pointer"
                    >
                      Challenge (C) · {hud.challengesLeft} Left
                    </button>
                  )}
                </div>
              )}
              {hud.playerInKitchen && hud.phase === 'rally' && (
                <div className="px-3 py-0.5 rounded bg-amber-500/90 text-[#0b1622] text-[11px] font-bold">
                  In Kitchen (NVZ) · No Volleying
                </div>
              )}
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 pointer-events-auto">
              {hud.lastShotSpeedMph > 0 && (
                <div className="hidden sm:block px-3 py-1.5 rounded-lg bg-[#0b1622]/82 border border-white/12 text-right">
                  <div className="font-display text-lg font-bold text-[#d9f22b] tabular-nums leading-none">
                    {hud.lastShotSpeedMph} MPH
                  </div>
                  <div className="text-[10px] text-slate-300 leading-tight mt-0.5">{hud.lastShotType}</div>
                  {hud.lastShotQuality && <div className={`text-[9px] font-bold uppercase tracking-widest ${hud.lastShotQuality === 'Pure' ? 'text-[#d9f22b]' : hud.lastShotQuality === 'Clean' ? 'text-sky-300' : 'text-amber-300'}`}>{hud.lastShotQuality}</div>}
                </div>
              )}
              <button
                onClick={handleToggleCommentator}
                className={`p-2.5 rounded-lg border transition-colors ${
                  save.commentatorMuted
                    ? 'bg-[#0b1622]/82 text-slate-400 border-white/12 hover:text-white'
                    : 'bg-[#0b1622]/82 hover:bg-[#142537] text-[#d9f22b] border-[#d9f22b]/35'
                }`}
                aria-label={save.commentatorMuted ? 'Turn on commentator' : 'Mute commentator'}
                title={save.commentatorMuted ? 'Commentator Off' : 'Commentator On'}
              >
                {save.commentatorMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                onClick={handleToggleMusic}
                className={`p-2.5 rounded-lg border transition-colors ${
                  save.musicMuted
                    ? 'bg-[#0b1622]/82 text-slate-400 border-white/12 hover:text-white'
                    : 'bg-[#0b1622]/82 hover:bg-[#142537] text-[#d9f22b] border-[#d9f22b]/35'
                }`}
                aria-label={save.musicMuted ? 'Unmute music' : 'Mute music'}
                title={save.musicMuted ? 'Music Off' : 'Music On'}
              >
                <Music className="w-4 h-4" />
              </button>
              <button
                onClick={handleToggleMute}
                className="p-2.5 rounded-lg bg-[#0b1622]/82 hover:bg-[#142537] text-white border border-white/12 transition-colors"
                aria-label={save.muted ? 'Unmute' : 'Mute'}
              >
                {save.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                onClick={handleOpenSettings}
                className="p-2.5 rounded-lg bg-[#0b1622]/82 hover:bg-[#142537] text-white border border-white/12 transition-colors"
                aria-label="Settings"
                title="Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="p-2.5 rounded-lg bg-[#0b1622]/82 hover:bg-[#142537] text-white border border-white/12 transition-colors"
                aria-label="Pause"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="absolute right-4 top-1/2 z-20 -translate-y-1/2 pointer-events-auto">
            {matchPanelOpen ? (
              <aside className="w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-white/15 bg-[#0b1622]/95 text-slate-100 shadow-2xl backdrop-blur-md">
                <header className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Match info</span>
                  <button onClick={() => setMatchPanelOpen(false)} className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close match info">
                    <X className="h-4 w-4" />
                  </button>
                </header>
                <section className="border-b border-white/8 p-3.5">
                  <button onClick={() => setShowSideGoal((open) => !open)} className="flex w-full items-center justify-between text-left text-xs font-semibold" aria-expanded={showSideGoal}>
                    <span>Side goal</span>{showSideGoal ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                  </button>
                  {showSideGoal && <div className="mt-2 rounded-lg border border-white/8 bg-white/5 px-2.5 py-2 text-[11px] text-slate-300">
                    <div>{hud.skillChallenge.title}</div>
                    <div className="mt-1 flex items-center justify-between text-slate-400"><span>{hud.skillChallenge.progress}/{hud.skillChallenge.target}</span><span>{hud.skillChallenge.completed ? 'Complete' : hud.practiceMode ? 'Practice' : `+$${hud.skillChallenge.reward}`}</span></div>
                  </div>}
                </section>
                <section className="p-3.5">
                  <button onClick={() => setShowControls((open) => !open)} className="flex w-full items-center justify-between text-left text-xs font-semibold" aria-expanded={showControls}>
                    <span>Controls</span>{showControls ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                  </button>
                  {showControls && <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] text-slate-400">
                    <span><b className="text-white">WASD</b> Move</span><span><b className="text-white">Space / LMB</b> Drive</span>
                    <span><b className="text-white">E / RMB</b> Dink</span><span><b className="text-white">Q</b> Lob</span>
                    <span><b className="text-white">F</b> Slice</span><span><b className="text-amber-300">C</b> Review · {hud.challengesLeft}</span>
                  </div>}
                </section>
              </aside>
            ) : (
              <button onClick={() => setMatchPanelOpen(true)} className="flex items-center gap-1.5 rounded-l-lg border border-r-0 border-white/15 bg-[#0b1622]/90 px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-200 shadow-lg backdrop-blur hover:bg-[#142537]" aria-label="Open match info">
                Info <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Bottom broadcast caption and shot charge only */}
          <div className="flex flex-col items-center gap-2">
            {hud.commentary && (
              <div
                key={hud.commentary.id}
                className={`max-w-xl px-4 py-2 rounded-lg border shadow-lg flex items-center gap-2.5 text-xs sm:text-sm font-medium ${
                  hud.commentary.speaker === 'referee'
                    ? 'bg-[#19160a]/94 border-amber-400/55 text-amber-50'
                    : hud.commentary.tone === 'matchpoint'
                    ? 'bg-[#1a1306]/92 border-amber-400/55 text-amber-100'
                    : hud.commentary.tone === 'hype'
                    ? 'bg-[#0d1f19]/92 border-emerald-400/45 text-emerald-50'
                    : hud.commentary.tone === 'fault'
                    ? 'bg-[#1f0d12]/92 border-rose-400/45 text-rose-100'
                    : 'bg-[#0b1622]/90 border-white/18 text-slate-100'
                }`}
              >
                <span
                  className={`flex items-center gap-1.5 shrink-0 text-[10px] font-bold tracking-wider uppercase ${
                    hud.commentary.speaker === 'referee' ? 'text-amber-300' : 'text-[#d9f22b]'
                  }`}
                >
                  {hud.commentary.speaker === 'referee' ? (
                    <>
                      <Flag className="w-3.5 h-3.5" />
                      REF
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      CALL
                    </>
                  )}
                </span>
                <span className="text-white/25 shrink-0">|</span>
                <span className="leading-snug">{hud.commentary.text}</span>
              </div>
            )}
            {hud.chargeRatio > 0.04 && (
              <div className="w-44 h-2 rounded-full bg-[#0b1622]/85 border border-white/20 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.chargeRatio > 0.7 ? 'bg-orange-400' : 'bg-[#d9f22b]'
                  }`}
                  style={{ width: `${Math.round(hud.chargeRatio * 100)}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* OFFICIAL VIDEO LINE REVIEW (HAWK-EYE) OVERLAY */}
      {hud.screen === 'playing' && hud.activeReview?.active && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#071019]/75 p-4 pointer-events-none">
          <div className="w-full max-w-sm bg-[#0f1d2c] border border-amber-400/50 rounded-xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3 bg-[#15263a] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-amber-300 uppercase">
                <Flag className="w-4 h-4" />
                Official Line Review
              </div>
              <span className="text-[11px] text-slate-300 capitalize">
                {hud.activeReview.lineKind} Camera
              </span>
            </div>

            {/* Zoomed-in Top-Down Court Line & Exact Ball Impact Mark */}
            <div className="p-5 flex flex-col items-center gap-4 bg-[#0b1622]">
              <svg viewBox="0 0 260 150" className="w-full max-w-[260px] rounded-lg border border-white/15 bg-[#1b5e96]">
                {/* Out-of-bounds apron tint */}
                <rect x="0" y="0" width="260" height="58" fill="#184a36" />
                {/* Painted crisp white court line */}
                <rect x="0" y="56" width="260" height="14" fill="#f8fafc" />
                {/* In-bounds blue acrylic */}
                <rect x="0" y="70" width="260" height="80" fill="#2168a3" />
                <text x="12" y="44" fill="rgba(255,255,255,0.65)" fontSize="10" fontWeight="700">OUT</text>
                <text x="12" y="92" fill="rgba(255,255,255,0.65)" fontSize="10" fontWeight="700">IN</text>

                {/* Exact Ball Footprint */}
                {hud.activeReview.status !== 'reviewing' ? (
                  <>
                    <circle
                      cx="130"
                      cy={hud.activeReview.status === 'overturned' ? 68 : 34}
                      r="17"
                      fill="#d9f22b"
                      stroke="#0f172a"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx="130"
                      cy={hud.activeReview.status === 'overturned' ? 68 : 34}
                      r="23"
                      fill="none"
                      stroke={hud.activeReview.status === 'overturned' ? '#4ade80' : '#f87171'}
                      strokeWidth="2"
                      strokeDasharray="4 3"
                    />
                  </>
                ) : (
                  <line x1="0" y1="63" x2="260" y2="63" stroke="#d9f22b" strokeWidth="2.5" strokeDasharray="8 6" />
                )}
              </svg>

              <div className="text-center space-y-1">
                <div
                  className={`font-display text-3xl font-extrabold tracking-wide ${
                    hud.activeReview.status === 'overturned'
                      ? 'text-emerald-300'
                      : hud.activeReview.status === 'stands'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                  }`}
                >
                  {hud.activeReview.status === 'reviewing'
                    ? 'CHECKING...'
                    : hud.activeReview.status === 'overturned'
                    ? 'IN · OVERTURNED'
                    : 'OUT · CALL STANDS'}
                </div>
                <div className="text-xs text-slate-300">
                  {hud.activeReview.verdictLabel}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {hud.screen === 'playing' && hud.paused && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#071019]/78 p-4">
          <div className="w-full max-w-sm bg-[#0f1d2c] border border-white/14 rounded-xl p-6 text-center space-y-5 shadow-2xl">
            <h2 className="font-display text-3xl font-bold text-white">Match Paused</h2>
            <div className="text-left space-y-1.5 px-1">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Commentator &amp; Umpire Volume</span>
                <span className="tabular-nums font-semibold text-[#d9f22b]">
                  {Math.round((save.commentatorVolume ?? 0.46) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.85}
                step={0.05}
                value={save.commentatorVolume ?? 0.46}
                onChange={(e) => handleVoiceVolumeChange(parseFloat(e.target.value))}
                className="w-full accent-[#d9f22b] cursor-pointer"
              />
            </div>
            <div className="space-y-2.5">
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="w-full py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm transition-colors"
              >
                Resume Match
              </button>
              <button
                onClick={() =>
                  engineRef.current?.startMatch({
                    mode: hud.mode,
                    difficulty: hud.difficulty,
                    opponent: hud.opponent,
                  })
                }
                className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/18 text-white font-semibold text-sm transition-colors"
              >
                Restart Match
              </button>
              <button
                onClick={() => engineRef.current?.setScreen('menu')}
                className="w-full py-2.5 rounded-lg bg-transparent hover:bg-white/8 text-slate-300 font-medium text-sm transition-colors"
              >
                Exit to Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-MATCH RESULT & CASH PAYOUT */}
      {hud.screen === 'result' && hud.matchReward && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#071019]/82 p-4">
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-[#0f1d2c] border border-white/14 rounded-xl shadow-2xl">
            <div className="px-6 py-5 border-b border-white/10 text-center">
              <div
                className={`text-xs font-semibold mb-1 ${
                  hud.matchWinner === 'player' ? 'text-[#d9f22b]' : 'text-rose-300'
                }`}
              >
                {hud.practiceMode ? 'Practice' : hud.mode === 'tournament' ? 'Courtline League' : hud.mode === 'multiplayer' ? 'Online 1v1' : 'Classic Match'} · Final Score
              </div>
              <h2 className="font-display text-4xl font-extrabold text-white leading-none">
                {hud.practiceMode ? hud.matchWinner === 'player' ? 'Nice work' : 'Session complete' : hud.matchWinner === 'player'
                  ? hud.mode === 'tournament' && save.tournament?.champion
                    ? 'Champion!'
                    : 'Victory!'
                  : 'Match Complete'}
              </h2>
              <div className="font-display text-5xl font-extrabold text-white tabular-nums mt-3">
                {hud.playerScore} <span className="text-white/30">–</span> {hud.aiScore}
              </div>
              <div className="text-xs text-slate-300 mt-1">
                You vs {hud.opponent.name}
              </div>
              {hud.mode !== 'multiplayer' && <div className="mt-4 rounded-lg border border-white/8 bg-white/5 px-3 py-2 text-left text-xs text-slate-300">
                <span className="mr-2 font-bold uppercase tracking-wider text-[#d9f22b]">Scouting note</span>{getOpponentTakeaway(hud.opponent.style)}
              </div>}
              <div className={`mt-2 text-xs ${hud.skillChallenge.completed ? 'text-[#d9f22b]' : 'text-slate-400'}`}>
                {hud.skillChallenge.completed ? `Side goal complete · ${hud.skillChallenge.title}` : `Side goal · ${hud.skillChallenge.title} (${hud.skillChallenge.progress}/${hud.skillChallenge.target})`}
              </div>
              {hud.practiceMode && <div className="mt-1 text-[11px] text-slate-500">Practice match · no record or prize</div>}
            </div>

            {/* Cash Earnings Breakdown */}
            {!hud.practiceMode && hud.mode !== 'multiplayer' && <div className="px-6 py-4 space-y-2 text-xs border-b border-white/10 bg-[#0b1622]">
              <div className="flex justify-between text-slate-300">
                <span>Match Prize</span>
                <span className="tabular-nums text-white font-semibold">+${hud.matchReward.base}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Winners, Aces &amp; Rally Bonus</span>
                <span className="tabular-nums text-white font-semibold">+${hud.matchReward.rallyBonus}</span>
              </div>
              {hud.matchReward.streakBonus > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>Win Streak Bonus</span>
                  <span className="tabular-nums text-emerald-300 font-semibold">+${hud.matchReward.streakBonus}</span>
                </div>
              )}
              {hud.matchReward.challengeBonus > 0 && (
                <div className="flex justify-between text-[#d9f22b] font-semibold">
                  <span>Skill Challenge</span>
                  <span className="tabular-nums">+${hud.matchReward.challengeBonus}</span>
                </div>
              )}
              {hud.matchReward.tournamentBonus > 0 && (
                <div className="flex justify-between text-amber-200 font-semibold">
                  <span>Championship Bonus</span>
                  <span className="tabular-nums">+${hud.matchReward.tournamentBonus}</span>
                </div>
              )}
              <div className="pt-2 border-t border-white/10 flex justify-between text-sm font-bold">
                <span className="text-white">Earned This Match</span>
                <span className="tabular-nums text-[#d9f22b]">+${hud.matchReward.total}</span>
              </div>
            </div>}

            {/* Quick Stats */}
            <div className="px-6 py-3 grid grid-cols-4 gap-2 text-center border-b border-white/10 text-[11px]">
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.matchStats.winners}</div>
                <div className="text-slate-400">Winners</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.matchStats.aces}</div>
                <div className="text-slate-400">Aces</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.matchStats.dinks}</div>
                <div className="text-slate-400">Dinks</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.matchStats.longestRally}</div>
                <div className="text-slate-400">Best Rally</div>
              </div>
            </div>

            {/* Actions */}
            <div className="p-5 space-y-2.5">
              {hud.practiceMode ? (
                <button onClick={handlePractice} className="w-full py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm transition-colors">Practice again</button>
              ) : hud.mode === 'tournament' ? (
                save.tournament?.active ? (
                  <div className="grid grid-cols-[1.2fr_0.8fr] gap-2.5">
                    <button onClick={handlePlayTournamentRound} className="py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm transition-colors">
                      Next: {nextTourOpponent?.name ?? 'Match'}
                    </button>
                    <button onClick={() => engineRef.current?.setScreen('bracket')} className="py-3 rounded-lg bg-white/10 hover:bg-white/18 text-white font-semibold text-sm transition-colors">
                      Bracket
                    </button>
                  </div>
                ) : (
                  <button onClick={() => engineRef.current?.setScreen('bracket')} className="w-full py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm transition-colors">
                    View Final Bracket
                  </button>
                )
              ) : hud.mode === 'multiplayer' ? (
                <div className="space-y-2">
                  {roomRoleRef.current === 'host' ? <button onClick={() => multiplayerRef.current?.send({ type: 'start-match', courtMap: save.courtMap ?? 'courtside' })} className="w-full py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm">Run it back</button> : <p className="rounded-lg bg-white/5 px-3 py-3 text-center text-xs text-slate-300">Ask the host to start the next match.</p>}
                  <button onClick={leaveMultiplayerRoom} className="w-full py-2 rounded-lg bg-white/10 text-xs font-semibold text-white">Leave room</button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button onClick={() => handlePlayClassic(hud.difficulty)} className="py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e5fb55] text-[#0b1622] font-bold text-sm transition-colors">
                    {Math.abs(hud.playerScore - hud.aiScore) <= 3 ? 'Run it back' : 'Rematch'}
                  </button>
                  <button onClick={handlePlayNextClassic} className="py-3 rounded-lg bg-white/10 hover:bg-white/18 text-white font-semibold text-sm transition-colors">
                    New rival
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={handleOpenShop}
                  className="py-2.5 rounded-lg bg-white/10 hover:bg-white/18 text-white font-semibold text-xs transition-colors"
                >
                  Paddle Shop (${save.cash})
                </button>
                <button
                  onClick={() => { if (hud.mode === 'multiplayer') leaveMultiplayerRoom(); engineRef.current?.setScreen('menu'); }}
                  className="py-2.5 rounded-lg bg-white/6 hover:bg-white/12 text-slate-200 font-semibold text-xs transition-colors"
                >
                  Main Menu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PADDLE SHOP MODAL */}
      {hud.screen === 'shop' && (
        <PaddleShopModal
          cash={save.cash}
          ownedIds={save.ownedPaddleIds}
          equippedId={save.equippedPaddleId}
          onBuy={handleBuyPaddle}
          onEquip={handleEquipPaddle}
          onClose={() => engineRef.current?.setScreen(save.tournament?.active ? 'bracket' : 'menu')}
        />
      )}

      {/* TOURNAMENT BRACKET MODAL */}
      {hud.screen === 'bracket' && (
        <TournamentBracketModal
          bracket={currentBracket}
          nextOpponent={nextTourOpponent}
          tournamentsWon={save.tournamentsWon}
          cash={save.cash}
          onPlayRound={handlePlayTournamentRound}
          onResetBracket={handleResetTournament}
          onOpenShop={handleOpenShop}
          onClose={() => engineRef.current?.setScreen('menu')}
        />
      )}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071019]/80 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) handleCloseSettings(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="settings-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/15 bg-[#0f1d2c] shadow-2xl">
            <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 id="settings-title" className="font-display text-2xl font-bold text-white">Settings</h2>
                <p className="mt-1 text-xs text-slate-400">Make the court feel right.</p>
              </div>
              <button onClick={handleCloseSettings} aria-label="Close settings" className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
            </header>
            <div className="grid gap-5 p-5 sm:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#d9f22b]">Audio</h3>
                {[
                  ['Game sound', !save.muted, handleToggleMute],
                  ['Music', !save.musicMuted, handleToggleMusic],
                  ['Commentary', !save.commentatorMuted, handleToggleCommentator],
                  ['Tennis ball hit sound', save.hitSoundEnabled !== false, handleToggleHitSound],
                ].map(([label, enabled, toggle]) => (
                  <button key={label as string} onClick={toggle as () => void} className="flex w-full items-center justify-between rounded-lg bg-white/5 px-3 py-2.5 text-sm text-slate-100 hover:bg-white/10">
                    <span>{label as string}</span><span className={`text-xs font-semibold ${enabled ? 'text-[#d9f22b]' : 'text-slate-500'}`}>{enabled ? 'ON' : 'OFF'}</span>
                  </button>
                ))}
                <label className="block pt-2 text-xs text-slate-400">Commentary volume <span className="float-right text-slate-200">{Math.round((save.commentatorVolume ?? 0.46) * 100)}%</span>
                  <input aria-label="Commentary volume" type="range" min="0" max="1" step="0.01" value={save.commentatorVolume ?? 0.46} onChange={(e) => handleVoiceVolumeChange(Number(e.target.value))} className="mt-2 w-full accent-[#d9f22b]" />
                </label>
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#d9f22b]">Controls</h3>
                {[
                  ['W A S D / Arrows', 'Move'],
                  ['Left click / Space', 'Drive'],
                  ['Right click / E / K', 'Dink'],
                  ['Q / L', 'Lob'],
                  ['F', 'Slice'],
                  ['Esc', 'Pause'],
                ].map(([key, action]) => <div key={key} className="flex items-center justify-between border-b border-white/5 py-2 text-sm"><span className="text-slate-300">{action}</span><kbd className="rounded bg-[#1b2d40] px-2 py-1 text-xs font-semibold text-white">{key}</kbd></div>)}
                <div className="pt-3">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-[#d9f22b]">Circle guides</h3>
                  {[
                    ['Your guide', save.playerGuideEnabled !== false, handleTogglePlayerGuide],
                    ['Opponent guide', save.opponentGuideEnabled !== false, handleToggleOpponentGuide],
                  ].map(([label, enabled, toggle]) => (
                    <button key={label as string} onClick={toggle as () => void} className="mb-1.5 flex w-full items-center justify-between rounded-lg bg-white/5 px-3 py-2.5 text-sm text-slate-100 hover:bg-white/10">
                      <span>{label as string}</span><span className={`text-xs font-semibold ${enabled ? 'text-[#d9f22b]' : 'text-slate-500'}`}>{enabled ? 'ON' : 'OFF'}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
      {multiplayerOpen && hud.screen === 'menu' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071019]/80 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setMultiplayerOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="multiplayer-title" className="w-full max-w-md rounded-xl border border-white/15 bg-[#0f1d2c] shadow-2xl">
            <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div><h2 id="multiplayer-title" className="font-display text-2xl font-bold text-white">Play a friend</h2><p className="mt-1 text-xs text-slate-400">Private online 1v1 · both players need the game open</p></div>
              <button onClick={() => setMultiplayerOpen(false)} aria-label="Close" className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
            </header>
            <div className="space-y-4 p-5">
              <label className="block text-xs font-semibold text-slate-300">Your name<input value={playerName} maxLength={20} onChange={(e) => setPlayerName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#091522] px-3 py-2.5 text-sm text-white outline-none focus:border-[#d9f22b]/60" /></label>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => connectMultiplayer('create')} disabled={networkStatus === 'connecting'} className="rounded-lg bg-[#d9f22b] px-3 py-3 text-sm font-bold text-[#0b1622] disabled:opacity-60">Create room</button>
                <div className="flex gap-2"><input aria-label="Room code" placeholder="ROOM CODE" maxLength={6} value={roomCodeInput} onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())} className="min-w-0 w-full rounded-lg border border-white/10 bg-[#091522] px-2 text-center text-sm font-bold tracking-widest text-white" /><button onClick={() => connectMultiplayer('join')} disabled={networkStatus === 'connecting' || roomCodeInput.length < 6} className="rounded-lg border border-white/15 px-3 text-sm font-semibold text-white disabled:opacity-50">Join</button></div>
              </div>
              <div className="rounded-lg bg-white/5 p-3 text-sm text-slate-300">
                {roomCode ? <><div className="flex items-center justify-between gap-3"><span>Room code</span><button type="button" onClick={copyRoomCode} aria-label={roomCodeCopied ? 'Room code copied' : 'Copy room code'} className="flex min-h-11 items-center gap-2 rounded-lg border border-[#d9f22b]/30 bg-[#d9f22b]/10 px-3 text-sm font-bold text-[#d9f22b] transition hover:bg-[#d9f22b]/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d9f22b]"><strong className="select-all text-xl tracking-[0.2em]">{roomCode}</strong>{roomCodeCopied ? <><Check className="h-4 w-4" /><span>Copied</span></> : <><Clipboard className="h-4 w-4" /><span>Copy</span></>}</button></div><p className="mt-2 text-xs text-slate-400">{roomPeer ? `${roomPeer} joined. Ready to play.` : 'Send this code to your friend so they can join.'}</p>{roomRole === 'host' && <button onClick={() => multiplayerRef.current?.send({ type: 'start-match', courtMap: save.courtMap ?? 'courtside' })} disabled={!roomPeer} className="mt-3 w-full rounded-lg bg-[#d9f22b] px-3 py-2.5 text-sm font-bold text-[#0b1622] disabled:opacity-40">Start match</button>}<button onClick={leaveMultiplayerRoom} className="mt-2 w-full rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5">Leave room</button></> : <p>Server: <span className={networkStatus === 'connected' ? 'text-[#d9f22b]' : 'text-slate-400'}>{networkStatus}</span></p>}
                {networkError && <p role="alert" className="mt-2 text-xs text-rose-300">{networkError}</p>}
                {networkStatus === 'error' && <p className="mt-2 text-xs text-amber-200">The multiplayer server is not configured or reachable yet. Set VITE_MULTIPLAYER_SERVER_URL to its public address.</p>}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
