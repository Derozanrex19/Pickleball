export type CommentaryTone = 'normal' | 'hype' | 'fault' | 'matchpoint' | 'referee' | 'warm';
export type CommentarySpeaker = 'commentator' | 'referee';

export interface CommentaryEvent {
  text: string;
  tone: CommentaryTone;
  speaker: CommentarySpeaker;
  id: number;
}

type CommentaryListener = (event: CommentaryEvent | null) => void;
type DuckListener = (ducked: boolean) => void;

const PICKLEBALL_LINES = {
  matchStartClassic: (opp: string) => [`${opp} across the net. Let's play.`, `Court is yours. ${opp} is ready.`, 'First to eleven. Play.'],
  matchStartTournament: (opp: string) => [`League match. ${opp} on the other side.`, `Next up: ${opp}. Let's go.`],
  smash: (byPlayer: boolean, opp: string) => byPlayer ? ['Crushed!', 'What a put-away!', 'Clean smash!'] : [`${opp} puts it away.`, `Big smash from ${opp}.`],
  lob: (byPlayer: boolean, opp: string) => byPlayer ? ['Nice touch lob.', 'Over their head. Great read.'] : [`${opp} sends it deep.`],
  thirdShotDrop: ['Soft hands.', 'Perfect drop.'],
  netCord: ['Net cord. Still alive.', 'It clips the tape!'],
  rallyHeat: (count: number) => count >= 14 ? [`${count}-shot rally!`, `Still going at ${count}.`] : count >= 10 ? ['Ten shots. No opening yet.'] : ['Good rally. Keep moving.'],
  ace: (_opp: string) => ['Ace. Painted the line.', 'Untouched serve.'],
  winnerPlayer: (_opp: string) => ['Great finish.', 'Winner down the line.', "That's the point."],
  winnerAi: (opp: string) => [`${opp} finds the angle.`, `${opp} finishes clean.`],
  pointPlayer: (pScore: number, aScore: number) => [`Point. ${pScore}-${aScore}.`, `You lead ${pScore}-${aScore}.`, `Good finish. ${pScore}-${aScore}.`],
  pointAi: (opp: string, aScore: number, pScore: number) => [`${opp} takes the point. ${aScore}-${pScore}.`, `Point ${opp}.`],
  sideOutToPlayer: (_pScore: number, _aScore: number) => ['Side out. Your serve.', 'Serve comes back to you.'],
  sideOutToAi: (opp: string, _aScore: number, _pScore: number) => [`Side out. ${opp} serves.`, `${opp} takes the serve.`],
  kitchenFault: ['Kitchen fault.', 'Foot in the kitchen.'],
  twoBounceFault: ['Let it bounce first.'],
  outBall: (byPlayer: boolean, opp: string, kind: 'long' | 'wide') => byPlayer ? [`Just ${kind}.`, `Close. Ball went ${kind}.`] : [`${opp} sends it ${kind}.`],
  netFault: (byPlayer: boolean, opp: string) => byPlayer ? ['Net. Reset and go again.'] : [`${opp} finds the net.`],
  gamePointPlayer: (pScore: number, aScore: number) => [`Match point. ${pScore}-${aScore}.`, 'One point to close it.'],
  gamePointAi: (opp: string, aScore: number, pScore: number) => [`Match point ${opp}. ${aScore}-${pScore}.`],
  deuce: (score: number) => [`Deuce. ${score} all.`],
  matchWinClassic: (opp: string, pScore: number, aScore: number) => [`That's yours. ${pScore}-${aScore}.`, `Match won over ${opp}.`],
  matchWinTournament: (opp: string, pScore: number, aScore: number) => [`Through to the next round. ${pScore}-${aScore}.`, `Big win over ${opp}.`],
  matchLoss: (opp: string, aScore: number, pScore: number) => [`Match to ${opp}. ${aScore}-${pScore}.`],
};

class PickleballCommentator {
  private muted = false;
  private masterMuted = false;
  // Balanced, gentle broadcast level (never too loud!)
  private volume = 0.46;
  private listener: CommentaryListener | null = null;
  private duckListener: DuckListener | null = null;
  private nextId = 1;
  private recentLines: string[] = [];
  private lastSpokenAt = 0;
  private currentPriority = 0;
  private clearTimer: number | null = null;
  private abortController: AbortController | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private clientCache = new Map<string, string>(); // key -> objectUrl
  private ttsRetryAfter = 0;

  public setListener(fn: CommentaryListener | null) {
    this.listener = fn;
  }

  public setDuckListener(fn: DuckListener | null) {
    this.duckListener = fn;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.cancelSpeech();
  }

  public setMasterMuted(muted: boolean) {
    this.masterMuted = muted;
    if (muted) this.cancelSpeech();
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0.05, Math.min(0.85, vol));
    if (this.currentAudio) {
      this.currentAudio.volume = this.volume;
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public cancelSpeech() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.duckListener?.(false);
    this.currentPriority = 0;
  }

  public clearCaption() {
    if (this.clearTimer !== null) {
      window.clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
    this.listener?.(null);
  }

  public stopAll() {
    this.cancelSpeech();
    this.clearCaption();
  }

  private pickRandom(pool: string[]): string {
    const filtered = pool.filter((line) => !this.recentLines.includes(line));
    const choices = filtered.length ? filtered : pool;
    const chosen = choices[Math.floor(Math.random() * choices.length)] ?? pool[0];
    this.recentLines.push(chosen);
    if (this.recentLines.length > 10) this.recentLines.shift();
    return chosen;
  }

  private base64ToObjectUrl(base64: string, mimeType: string): string {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
    return URL.createObjectURL(blob);
  }

  private speakLocal(text: string, speaker: CommentarySpeaker) {
    if (this.muted || this.masterMuted || !('speechSynthesis' in window)) return;
    this.cancelSpeech();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices().filter((item) => item.lang.toLowerCase().startsWith('en'));
    const voice = voices.find((item) => /natural|neural|premium|enhanced|google/i.test(item.name)) ?? voices.find((item) => !item.localService);
    if (!voice) return;
    utterance.voice = voice;
    utterance.rate = speaker === 'referee' ? 0.96 : 1.06;
    utterance.pitch = speaker === 'referee' ? 0.92 : 1;
    utterance.volume = this.volume;
    this.duckListener?.(true);
    utterance.onend = utterance.onerror = () => {
      this.duckListener?.(false);
      this.currentPriority = 0;
    };
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);
  }

  public say(
    pool: string[] | string,
    tone: CommentaryTone = 'normal',
    priority: number = 2,
    minGapMs = 0,
    speaker: CommentarySpeaker = 'commentator'
  ) {
    const now = performance.now();
    // Keep mid-rally chatter breezy and never spammy
    if (priority < 3 && now - this.lastSpokenAt < Math.max(minGapMs, 3800)) {
      return;
    }
    if (priority < this.currentPriority && now - this.lastSpokenAt < 2600) {
      return;
    }

    const text = Array.isArray(pool) ? this.pickRandom(pool) : pool;
    this.lastSpokenAt = now;
    this.currentPriority = priority;

    // Show expressive broadcast caption right away
    const event: CommentaryEvent = { text, tone, speaker, id: this.nextId++ };
    this.listener?.(event);

    if (this.clearTimer !== null) {
      window.clearTimeout(this.clearTimer);
    }
    const displayMs = Math.min(6200, Math.max(3200, text.length * 68));
    this.clearTimer = window.setTimeout(() => {
      this.listener?.(null);
      this.currentPriority = 0;
      this.clearTimer = null;
    }, displayMs);

    if (this.muted || this.masterMuted) return;

    // Prefer server TTS, with local speech when the service is unavailable.
    void this.fetchAndPlayHumanVoice(text, tone, speaker, event.id);
  }

  private async fetchAndPlayHumanVoice(
    text: string,
    tone: CommentaryTone,
    speaker: CommentarySpeaker,
    eventId: number
  ) {
    this.cancelSpeech();
    const cacheKey = `${speaker}|${tone}|${text}`;
    let objectUrl = this.clientCache.get(cacheKey);

    if (!objectUrl) {
      if (Date.now() < this.ttsRetryAfter) {
        this.speakLocal(text, speaker);
        return;
      }
      const controller = new AbortController();
      this.abortController = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch('/api/commentary/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, tone, speaker }),
          signal: controller.signal,
        });
        if (!res.ok) {
          if (res.status === 429) this.ttsRetryAfter = Date.now() + 60_000;
          this.speakLocal(text, speaker);
          return;
        }
        const json = (await res.json()) as { data?: string; mimeType?: string };
        if (!json.data) {
          this.speakLocal(text, speaker);
          return;
        }
        objectUrl = this.base64ToObjectUrl(json.data, json.mimeType || 'audio/wav');
        if (this.clientCache.size > 120) {
          const firstKey = this.clientCache.keys().next().value;
          if (firstKey) {
            const oldUrl = this.clientCache.get(firstKey);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            this.clientCache.delete(firstKey);
          }
        }
        this.clientCache.set(cacheKey, objectUrl);
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.warn('[Commentator TTS skipped]', err);
        }
        if (eventId + 1 >= this.nextId) this.speakLocal(text, speaker);
        return;
      } finally {
        window.clearTimeout(timeoutId);
        if (this.abortController === controller) {
          this.abortController = null;
        }
      }
    }

    // Ignore stale response if a newer high-priority line started meanwhile
    if (this.muted || this.masterMuted || eventId + 1 < this.nextId) return;

    try {
      const el = new Audio(objectUrl);
      el.volume = speaker === 'referee' ? Math.min(0.85, this.volume * 1.05) : this.volume;
      this.currentAudio = el;
      this.duckListener?.(true);

      const done = () => {
        if (this.currentAudio === el) {
          this.currentAudio = null;
          this.duckListener?.(false);
          this.currentPriority = 0;
        }
      };
      el.onended = done;
      el.onerror = done;
      await el.play();
    } catch {
      this.speakLocal(text, speaker);
    }
  }

  // ---- Official Referee Spoken Decisions ----

  public onRefereeCall(text: string, isFault: boolean, priority = 4) {
    this.say(text, isFault ? 'fault' : 'referee', priority, 0, 'referee');
  }

  public onChallengeStart() {
    this.say('Review requested. Hold.', 'referee', 5, 0, 'referee');
  }

  public onChallengeVerdict(overturned: boolean, distanceCm: number) {
    const absCm = Math.max(0.5, Math.abs(distanceCm)).toFixed(1);
    this.say(overturned ? `Overturned. In by ${absCm} cm.` : `Call stands. Out by ${absCm} cm.`, overturned ? 'hype' : 'fault', 5, 0, 'referee');
  }

  // ---- Play-by-play ----

  public onMatchStart(mode: 'classic' | 'tournament' | 'multiplayer', oppName: string) {
    this.say(
      mode === 'tournament'
        ? PICKLEBALL_LINES.matchStartTournament(oppName)
        : PICKLEBALL_LINES.matchStartClassic(oppName),
      mode === 'tournament' ? 'matchpoint' : 'warm',
      4,
      0,
      'commentator'
    );
  }

  public onShot(
    shotType: 'drive' | 'dink' | 'lob' | 'slice' | 'smash' | 'serve',
    byPlayer: boolean,
    oppName: string,
    rallyCount: number,
    isThirdShotDrop: boolean,
    speedMph = 0
  ) {
    if (shotType === 'smash') {
      this.say(speedMph >= 45
        ? (byPlayer ? [`${speedMph} miles an hour. Put away.`, `That's ${speedMph} miles an hour past ${oppName}.`] : [`${oppName} brings ${speedMph} miles an hour.`, `${speedMph} miles an hour. No chance on that one.`])
        : PICKLEBALL_LINES.smash(byPlayer, oppName), 'hype', 2, 2600, 'commentator');
      return;
    }
    if (shotType === 'lob') {
      this.say(PICKLEBALL_LINES.lob(byPlayer, oppName), 'normal', 1, 4800, 'commentator');
      return;
    }
    if (isThirdShotDrop && shotType === 'dink') {
      this.say(PICKLEBALL_LINES.thirdShotDrop, 'normal', 1, 5200, 'commentator');
      return;
    }
    if (rallyCount === 6 || rallyCount === 10 || rallyCount === 14 || rallyCount === 18) {
      this.say(PICKLEBALL_LINES.rallyHeat(rallyCount), rallyCount >= 10 ? 'hype' : 'normal', 2, 3200, 'commentator');
    }
  }

  public onNetCord() {
    this.say(PICKLEBALL_LINES.netCord, 'hype', 2, 2600, 'commentator');
  }

  public onPointEnd(opts: {
    rallyWinner: 'player' | 'ai';
    scoredPoint: boolean;
    serverNow: 'player' | 'ai';
    playerScore: number;
    aiScore: number;
    targetScore: number;
    oppName: string;
    reason: string;
    isAce: boolean;
    isWinner: boolean;
    matchWinner: 'player' | 'ai' | null;
    mode: 'classic' | 'tournament' | 'multiplayer';
    rallyCount?: number;
    lastShotType?: string;
  }) {
    const {
      rallyWinner,
      scoredPoint,
      serverNow,
      playerScore,
      aiScore,
      targetScore,
      oppName,
      reason,
      isAce,
      isWinner,
      matchWinner,
      mode,
      rallyCount = 0,
      lastShotType = '',
    } = opts;

    if (matchWinner === 'player') {
      this.say(
        mode === 'tournament'
          ? PICKLEBALL_LINES.matchWinTournament(oppName, playerScore, aiScore)
          : PICKLEBALL_LINES.matchWinClassic(oppName, playerScore, aiScore),
        'matchpoint',
        5,
        0,
        'commentator'
      );
      return;
    }
    if (matchWinner === 'ai') {
      this.say(PICKLEBALL_LINES.matchLoss(oppName, aiScore, playerScore), 'fault', 5, 0, 'commentator');
      return;
    }

    const rallyNote = rallyCount >= 8
      ? [`After ${rallyCount} shots, you find the opening.`, `A ${rallyCount}-shot rally, and someone finally blinks.`]
      : rallyCount >= 4 ? [`You kept that rally alive for ${rallyCount} shots.`, `${rallyCount} shots before the point was settled.`] : [];
    const scoreNote = playerScore === aiScore
      ? [`All square at ${playerScore}.`, `Level at ${playerScore} apiece.`]
      : Math.abs(playerScore - aiScore) === 1
        ? [`${playerScore > aiScore ? 'You edge ahead' : `${oppName} edges ahead`} ${playerScore}-${aiScore}.`, `Just one in it: ${playerScore}-${aiScore}.`]
        : [`The gap is ${Math.abs(playerScore - aiScore)} now. ${playerScore}-${aiScore}.`, `Score moves to ${playerScore}-${aiScore}.`];
    const shotNote = lastShotType === 'Smash' ? ['Finished with a smash.', 'The smash ends it.']
      : lastShotType === 'Dink' ? ['A soft touch takes the point.', 'The dink does the job.']
        : lastShotType === 'Lob' ? ['The lob lands and the point is yours.', 'Good height on that finish.'] : [];

    const playerHasMatchPoint = serverNow === 'player' && playerScore >= targetScore - 1 && playerScore - aiScore >= 1;
    const aiHasMatchPoint = serverNow === 'ai' && aiScore >= targetScore - 1 && aiScore - playerScore >= 1;
    if (playerHasMatchPoint) {
      this.say(PICKLEBALL_LINES.gamePointPlayer(playerScore, aiScore), 'matchpoint', 4, 0, 'commentator');
      return;
    }
    if (aiHasMatchPoint) {
      this.say(PICKLEBALL_LINES.gamePointAi(oppName, aiScore, playerScore), 'matchpoint', 4, 0, 'commentator');
      return;
    }
    if (scoredPoint && playerScore === aiScore && playerScore >= targetScore - 2) {
      this.say(PICKLEBALL_LINES.deuce(playerScore), 'matchpoint', 4, 0, 'commentator');
      return;
    }

    if (isAce && rallyWinner === 'player') {
      this.say([...PICKLEBALL_LINES.ace(oppName), `Ace. ${playerScore}-${aiScore}.`], 'hype', 4, 0, 'commentator');
      return;
    }
    if (isWinner) {
      this.say(
        rallyWinner === 'player'
          ? PICKLEBALL_LINES.winnerPlayer(oppName)
          : PICKLEBALL_LINES.winnerAi(oppName),
        rallyWinner === 'player' ? 'hype' : 'normal',
        3,
        0,
        'commentator'
      );
      return;
    }

    const r = reason.toLowerCase();
    if (r.includes('kitchen')) {
      this.say(PICKLEBALL_LINES.kitchenFault, 'fault', 3, 0, 'commentator');
      return;
    }
    if (r.includes('two-bounce') || r.includes('must bounce')) {
      this.say(PICKLEBALL_LINES.twoBounceFault, 'fault', 3, 0, 'commentator');
      return;
    }

    if (!scoredPoint) {
      if (rallyWinner === 'player') {
        this.say(PICKLEBALL_LINES.sideOutToPlayer(playerScore, aiScore), 'normal', 3, 0, 'commentator');
      } else {
        this.say(PICKLEBALL_LINES.sideOutToAi(oppName, aiScore, playerScore), 'fault', 3, 0, 'commentator');
      }
      return;
    }

    if (r.includes('net fault') || r === 'short') {
      this.say(PICKLEBALL_LINES.netFault(rallyWinner === 'ai', oppName), rallyWinner === 'player' ? 'normal' : 'fault', 3, 0, 'commentator');
      return;
    }
    if (r.includes('long')) {
      this.say(PICKLEBALL_LINES.outBall(rallyWinner === 'ai', oppName, 'long'), rallyWinner === 'player' ? 'normal' : 'fault', 3, 0, 'commentator');
      return;
    }
    if (r.includes('wide')) {
      this.say(PICKLEBALL_LINES.outBall(rallyWinner === 'ai', oppName, 'wide'), rallyWinner === 'player' ? 'normal' : 'fault', 3, 0, 'commentator');
      return;
    }

    if (rallyWinner === 'player') {
      this.say([...rallyNote, ...shotNote, ...scoreNote, ...PICKLEBALL_LINES.pointPlayer(playerScore, aiScore)], 'hype', 3, 0, 'commentator');
    } else {
      const aiContext = rallyCount >= 4
        ? [`${oppName} wins the ${rallyCount}-shot rally.`, `${oppName} stays patient and takes it.`] : [];
      const aiShot = lastShotType === 'Smash' ? [`${oppName} finishes with a smash.`] : [];
      this.say([...aiContext, ...aiShot, ...scoreNote, ...PICKLEBALL_LINES.pointAi(oppName, aiScore, playerScore)], 'fault', 3, 0, 'commentator');
    }
  }
}

export const commentator = new PickleballCommentator();
