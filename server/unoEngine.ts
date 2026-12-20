import crypto from 'node:crypto';
import type {
  UnoBotSpeech,
  UnoCard,
  UnoCardColor,
  UnoCardValue,
  UnoClientState,
  UnoColor,
  UnoLogEntry,
  UnoPhase,
  UnoRoomSettings,
} from '../src/types/uno.ts';

interface InternalUnoPlayer {
  id: string;
  name: string;
  avatarId: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  hand: UnoCard[];
  calledUno: boolean;
  score: number;
}

interface UnoRoom {
  code: string;
  sessionId?: string;
  isPrivate: boolean;
  phase: UnoPhase;
  hostId: string;
  settings: UnoRoomSettings;
  players: InternalUnoPlayer[];
  deck: UnoCard[];
  discard: UnoCard[];
  activeColor: UnoColor;
  currentTurnIdx: number;
  direction: 1 | -1;
  pendingDrawCount: number;
  mustPassOrPlayDrawnId: string | null;
  unoCatchableId: string | null;
  winnerId: string | null;
  winnerScoreEarned: number;
  roundNumber: number;
  logs: UnoLogEntry[];
  lastBotSpeech: UnoBotSpeech | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  onUpdate: (room: UnoRoom) => void;
  updatedAt: number;
}

const BOT_NAMES = ['Sardor Bot', 'Alina Bot', 'Jasur Bot', 'Malika Bot', 'Timur Bot', 'Dina Bot'];
const BOT_AVATARS = ['azure', 'rose', 'emerald', 'amber', 'spade', 'crown'];
const COLORS: UnoColor[] = ['red', 'blue', 'green', 'yellow'];

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

export function generateUnoRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createDeck(): UnoCard[] {
  const deck: UnoCard[] = [];
  for (const color of COLORS) {
    deck.push({ id: uid('c'), color, value: '0' });
    const doubled: UnoCardValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'];
    for (const v of doubled) {
      deck.push({ id: uid('c'), color, value: v });
      deck.push({ id: uid('c'), color, value: v });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: uid('c'), color: 'wild', value: 'wild' });
    deck.push({ id: uid('c'), color: 'wild', value: 'wild4' });
  }
  return shuffle(deck);
}

function cardPoints(card: UnoCard): number {
  if (card.value === 'wild' || card.value === 'wild4') return 50;
  if (card.value === 'skip' || card.value === 'reverse' || card.value === 'draw2') return 20;
  return Number(card.value) || 0;
}

export function canPlayUnoCard(
  card: UnoCard,
  topCard: UnoCard | null,
  activeColor: UnoColor,
  pendingDrawCount: number,
  stackDrawCards: boolean,
): boolean {
  if (!topCard) return true;
  if (pendingDrawCount > 0) {
    if (!stackDrawCards) return false;
    if (topCard.value === 'draw2' && (card.value === 'draw2' || card.value === 'wild4')) return true;
    if (topCard.value === 'wild4' && card.value === 'wild4') return true;
    return false;
  }
  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (card.value === topCard.value) return true;
  return false;
}

export class UnoEngine {
  rooms = new Map<string, UnoRoom>();
  private broadcastFn: (room: UnoRoom) => void;

  constructor(broadcastFn: (room: UnoRoom) => void) {
    this.broadcastFn = broadcastFn;
  }

  private pushLog(room: UnoRoom, key: string, params?: Record<string, string | number>) {
    room.logs.push({ id: uid('log'), key, params, ts: Date.now() });
    if (room.logs.length > 40) room.logs.splice(0, room.logs.length - 40);
  }

  private clearBotTimer(room: UnoRoom) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  private notify(room: UnoRoom) {
    room.updatedAt = Date.now();
    this.broadcastFn(room);
  }

  createRoom(host: { id: string; name: string; avatarId: string }, isPrivate: boolean, botCount = 0): UnoRoom {
    let code = generateUnoRoomCode();
    while (this.rooms.has(code)) code = generateUnoRoomCode();

    const room: UnoRoom = {
      code,
      isPrivate,
      phase: 'lobby',
      hostId: host.id,
      settings: {
        stackDrawCards: true,
        maxPlayers: 4,
      },
      players: [
        {
          id: host.id,
          name: host.name.slice(0, 24) || 'Player',
          avatarId: host.avatarId || 'crown',
          isBot: false,
          isHost: true,
          connected: true,
          hand: [],
          calledUno: false,
          score: 0,
        },
      ],
      deck: [],
      discard: [],
      activeColor: 'red',
      currentTurnIdx: 0,
      direction: 1,
      pendingDrawCount: 0,
      mustPassOrPlayDrawnId: null,
      unoCatchableId: null,
      winnerId: null,
      winnerScoreEarned: 0,
      roundNumber: 0,
      logs: [],
      lastBotSpeech: null,
      botTimer: null,
      onUpdate: this.broadcastFn,
      updatedAt: Date.now(),
    };

    const clampedBots = Math.max(0, Math.min(3, botCount));
    for (let i = 0; i < clampedBots; i++) {
      this.addBotInternal(room);
    }

    this.rooms.set(code, room);
    this.pushLog(room, 'uno.log.roomCreated', { code });
    this.notify(room);
    return room;
  }

  private addBotInternal(room: UnoRoom) {
    if (room.players.length >= room.settings.maxPlayers) return;
    const usedNames = new Set(room.players.map((p) => p.name));
    const idx = BOT_NAMES.findIndex((n) => !usedNames.has(n));
    const name = idx >= 0 ? BOT_NAMES[idx] : `Bot ${room.players.length + 1}`;
    const avatarId = BOT_AVATARS[room.players.length % BOT_AVATARS.length];
    room.players.push({
      id: uid('bot'),
      name,
      avatarId,
      isBot: true,
      isHost: false,
      connected: true,
      hand: [],
      calledUno: false,
      score: 0,
    });
  }

  joinRoom(code: string, player: { id: string; name: string; avatarId: string }): UnoRoom | { error: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'ROOM_NOT_FOUND' };

    const existing = room.players.find((p) => p.id === player.id);
    if (existing) {
      existing.connected = true;
      existing.name = player.name.slice(0, 24) || existing.name;
      existing.avatarId = player.avatarId || existing.avatarId;
      this.notify(room);
      return room;
    }

    if (room.phase !== 'lobby') return { error: 'GAME_ALREADY_STARTED' };
    if (room.players.length >= room.settings.maxPlayers) return { error: 'ROOM_FULL' };

    room.players.push({
      id: player.id,
      name: player.name.slice(0, 24) || 'Player',
      avatarId: player.avatarId || 'azure',
      isBot: false,
      isHost: false,
      connected: true,
      hand: [],
      calledUno: false,
      score: 0,
    });
    this.pushLog(room, 'uno.log.playerJoined', { name: player.name });
    this.notify(room);
    return room;
  }

  listPublicRooms() {
    return [...this.rooms.values()]
      .filter((r) => !r.isPrivate && r.phase === 'lobby' && r.players.length < r.settings.maxPlayers)
      .map((r) => ({
        code: r.code,
        hostName: r.players.find((p) => p.isHost)?.name || 'Host',
        playerCount: r.players.length,
        maxPlayers: r.settings.maxPlayers,
        stackDrawCards: r.settings.stackDrawCards,
      }));
  }

  handleDisconnect(playerId: string) {
    for (const room of this.rooms.values()) {
      const p = room.players.find((x) => x.id === playerId);
      if (p) {
        p.connected = false;
        this.notify(room);
      }
    }
  }

  leaveRoom(code: string, playerId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return;
    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;

    if (room.phase === 'lobby') {
      const leaving = room.players[idx];
      room.players.splice(idx, 1);
      if (leaving.isHost) {
        const nextHuman = room.players.find((p) => !p.isBot);
        if (nextHuman) {
          nextHuman.isHost = true;
          room.hostId = nextHuman.id;
        } else {
          this.clearBotTimer(room);
          this.rooms.delete(room.code);
          return;
        }
      }
      this.notify(room);
    } else {
      room.players[idx].connected = false;
      const anyConnectedHuman = room.players.some((p) => !p.isBot && p.connected);
      if (!anyConnectedHuman) {
        this.clearBotTimer(room);
      }
      this.notify(room);
    }
  }

  addBot(code: string, requesterId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'lobby' || room.hostId !== requesterId) return;
    this.addBotInternal(room);
    this.notify(room);
  }

  removeBot(code: string, requesterId: string, botId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'lobby' || room.hostId !== requesterId) return;
    const idx = room.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx >= 0) {
      room.players.splice(idx, 1);
      this.notify(room);
    }
  }

  updateSettings(code: string, requesterId: string, patch: Partial<UnoRoomSettings>) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'lobby' || room.hostId !== requesterId) return;
    if (typeof patch.stackDrawCards === 'boolean') room.settings.stackDrawCards = patch.stackDrawCards;
    this.notify(room);
  }

  syncRoomFromFirestore(opts: {
    code: string;
    sessionId?: string;
    hostId: string;
    isPrivate: boolean;
    stackDrawCards: boolean;
    roster: { id: string; name: string; avatarId: string; isBot?: boolean }[];
  }): { room: UnoRoom; alreadyStartedSession: boolean } {
    const code = opts.code.toUpperCase();
    let room = this.rooms.get(code);
    if (!room) {
      room = {
        code,
        sessionId: opts.sessionId,
        isPrivate: opts.isPrivate,
        phase: 'lobby',
        hostId: opts.hostId,
        settings: { stackDrawCards: opts.stackDrawCards, maxPlayers: 4 },
        players: [],
        deck: [],
        discard: [],
        activeColor: 'red',
        currentTurnIdx: 0,
        direction: 1,
        pendingDrawCount: 0,
        mustPassOrPlayDrawnId: null,
        unoCatchableId: null,
        winnerId: null,
        winnerScoreEarned: 0,
        roundNumber: 0,
        logs: [],
        lastBotSpeech: null,
        botTimer: null,
        onUpdate: this.broadcastFn,
        updatedAt: Date.now(),
      };
      this.rooms.set(code, room);
    }

    // If this exact shared sessionId is already running or finished, NEVER re-initialize it.
    if (opts.sessionId && room.sessionId === opts.sessionId && room.phase !== 'lobby') {
      for (const r of opts.roster) {
        const existing = room.players.find((p) => p.id === r.id);
        if (existing) existing.connected = true;
      }
      return { room, alreadyStartedSession: true };
    }

    // New shared sessionId (e.g., fresh start or Play Again): reset to lobby with canonical player order
    const isNewSession = Boolean(opts.sessionId && room.sessionId !== opts.sessionId);
    if (isNewSession) {
      this.clearBotTimer(room);
      room.phase = 'lobby';
      room.sessionId = opts.sessionId;
    }

    room.hostId = opts.hostId;
    room.isPrivate = opts.isPrivate;
    room.settings.stackDrawCards = opts.stackDrawCards;

    if (room.phase === 'lobby') {
      const seen = new Set<string>();
      const prevScores = new Map(room.players.map((p) => [p.id, p.score]));
      room.players = [];
      for (const r of opts.roster.slice(0, 4)) {
        if (!r.id || seen.has(r.id)) continue;
        seen.add(r.id);
        room.players.push({
          id: r.id,
          name: r.name.slice(0, 24) || 'Player',
          avatarId: r.avatarId || 'crown',
          isBot: Boolean(r.isBot) || r.id.startsWith('bot_'),
          isHost: !r.isBot && r.id === opts.hostId,
          connected: true,
          hand: [],
          calledUno: false,
          score: prevScores.get(r.id) || 0,
        });
      }
    } else {
      for (const r of opts.roster) {
        const existing = room.players.find((p) => p.id === r.id);
        if (existing) existing.connected = true;
      }
    }
    this.notify(room);
    return { room, alreadyStartedSession: false };
  }

  startGame(
    code: string,
    requesterId: string,
    allowFillBots = true,
    opts?: { firstTurnId?: string; bypassHostCheck?: boolean },
  ): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'ROOM_NOT_FOUND' };
    if (!opts?.bypassHostCheck && room.hostId !== requesterId) return { error: 'NOT_HOST' };
    if (room.players.length < 2) {
      if (allowFillBots) {
        this.addBotInternal(room);
      } else {
        return { error: 'NOT_ENOUGH_PLAYERS' };
      }
    }

    this.clearBotTimer(room);
    room.phase = 'playing';
    room.roundNumber += 1;
    room.deck = createDeck();
    room.discard = [];
    room.direction = 1;
    room.pendingDrawCount = 0;
    room.mustPassOrPlayDrawnId = null;
    room.unoCatchableId = null;
    room.winnerId = null;
    room.winnerScoreEarned = 0;
    room.lastBotSpeech = null;

    for (const p of room.players) {
      p.hand = [];
      p.calledUno = false;
    }

    for (let c = 0; c < 7; c++) {
      for (const p of room.players) {
        p.hand.push(this.drawOneCard(room));
      }
    }

    // Flip first non-wild4 card onto discard
    let starter = this.drawOneCard(room);
    while (starter.value === 'wild4') {
      room.deck.unshift(starter);
      starter = this.drawOneCard(room);
    }
    room.discard.push(starter);
    room.activeColor = starter.color === 'wild' ? COLORS[Math.floor(Math.random() * COLORS.length)] : starter.color;
    const requestedIdx = opts?.firstTurnId
      ? room.players.findIndex((p) => p.id === opts.firstTurnId)
      : -1;
    room.currentTurnIdx = requestedIdx >= 0 ? requestedIdx : Math.floor(Math.random() * room.players.length);

    if (starter.value === 'skip') {
      this.advanceTurn(room, 1);
    } else if (starter.value === 'reverse') {
      room.direction = -1;
    } else if (starter.value === 'draw2') {
      room.pendingDrawCount = 2;
    }

    this.pushLog(room, 'uno.log.gameStarted', { round: room.roundNumber });
    this.notify(room);
    this.scheduleBotIfNeeded(room);
    return {};
  }

  private drawOneCard(room: UnoRoom): UnoCard {
    if (room.deck.length === 0) {
      if (room.discard.length > 1) {
        const top = room.discard.pop()!;
        room.deck = shuffle(room.discard);
        room.discard = [top];
      } else {
        room.deck = createDeck();
      }
    }
    return room.deck.pop()!;
  }

  private advanceTurn(room: UnoRoom, steps = 1) {
    const n = room.players.length;
    if (n === 0) return;
    room.currentTurnIdx = (((room.currentTurnIdx + room.direction * steps) % n) + n) % n;
    room.mustPassOrPlayDrawnId = null;
  }

  playCard(code: string, playerId: string, cardId: string, chosenColor?: UnoColor): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'playing') return { error: 'INVALID_PHASE' };

    const playerIdx = room.players.findIndex((p) => p.id === playerId);
    if (playerIdx !== room.currentTurnIdx) return { error: 'NOT_YOUR_TURN' };

    const player = room.players[playerIdx];
    const cardIdx = player.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) return { error: 'CARD_NOT_FOUND' };

    if (room.mustPassOrPlayDrawnId && room.mustPassOrPlayDrawnId !== cardId) {
      return { error: 'MUST_PLAY_DRAWN_OR_PASS' };
    }

    const card = player.hand[cardIdx];
    const topCard = room.discard[room.discard.length - 1] || null;
    if (!canPlayUnoCard(card, topCard, room.activeColor, room.pendingDrawCount, room.settings.stackDrawCards)) {
      return { error: 'ILLEGAL_MOVE' };
    }

    // Clear previous catchable UNO if turn moved on
    if (room.unoCatchableId && room.unoCatchableId !== player.id) {
      room.unoCatchableId = null;
    }

    player.hand.splice(cardIdx, 1);
    room.discard.push(card);

    if (card.color === 'wild') {
      room.activeColor = chosenColor && COLORS.includes(chosenColor) ? chosenColor : 'red';
    } else {
      room.activeColor = card.color;
    }

    this.pushLog(room, 'uno.log.played', {
      name: player.name,
      card: card.value.toUpperCase(),
      color: room.activeColor,
    });

    // Check UNO win
    if (player.hand.length === 0) {
      let earned = 0;
      for (const other of room.players) {
        if (other.id !== player.id) {
          for (const oc of other.hand) earned += cardPoints(oc);
        }
      }
      player.score += earned;
      room.winnerId = player.id;
      room.winnerScoreEarned = earned;
      room.phase = 'finished';
      room.unoCatchableId = null;
      this.clearBotTimer(room);
      this.pushLog(room, 'uno.log.won', { name: player.name, points: earned });
      this.notify(room);
      return {};
    }

    if (player.hand.length === 1) {
      if (!player.calledUno) {
        room.unoCatchableId = player.id;
      }
    } else {
      player.calledUno = false;
      if (room.unoCatchableId === player.id) room.unoCatchableId = null;
    }

    // Apply card effect
    if (card.value === 'reverse') {
      if (room.players.length === 2) {
        // Reverse acts as Skip in 2-player UNO
        this.pushLog(room, 'uno.log.skipped');
        this.advanceTurn(room, 2);
      } else {
        room.direction = room.direction === 1 ? -1 : 1;
        this.pushLog(room, 'uno.log.reversed');
        this.advanceTurn(room, 1);
      }
    } else if (card.value === 'skip') {
      const skippedPlayer = room.players[(((room.currentTurnIdx + room.direction) % room.players.length) + room.players.length) % room.players.length];
      this.pushLog(room, 'uno.log.skippedName', { name: skippedPlayer.name });
      this.advanceTurn(room, 2);
    } else if (card.value === 'draw2') {
      room.pendingDrawCount += 2;
      this.advanceTurn(room, 1);
      if (!room.settings.stackDrawCards) {
        this.forcePendingDraw(room);
      }
    } else if (card.value === 'wild4') {
      room.pendingDrawCount += 4;
      this.advanceTurn(room, 1);
      if (!room.settings.stackDrawCards) {
        this.forcePendingDraw(room);
      }
    } else {
      this.advanceTurn(room, 1);
    }

    this.notify(room);
    this.scheduleBotIfNeeded(room);
    return {};
  }

  private forcePendingDraw(room: UnoRoom) {
    const victim = room.players[room.currentTurnIdx];
    const count = room.pendingDrawCount;
    for (let i = 0; i < count; i++) victim.hand.push(this.drawOneCard(room));
    victim.calledUno = false;
    room.pendingDrawCount = 0;
    this.pushLog(room, 'uno.log.drewPenalty', { name: victim.name, count });
    this.advanceTurn(room, 1);
  }

  drawCard(code: string, playerId: string): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'playing') return { error: 'INVALID_PHASE' };
    const playerIdx = room.players.findIndex((p) => p.id === playerId);
    if (playerIdx !== room.currentTurnIdx) return { error: 'NOT_YOUR_TURN' };
    if (room.mustPassOrPlayDrawnId) return { error: 'ALREADY_DREW' };

    const player = room.players[playerIdx];
    if (room.pendingDrawCount > 0) {
      this.forcePendingDraw(room);
      this.notify(room);
      this.scheduleBotIfNeeded(room);
      return {};
    }

    const drawn = this.drawOneCard(room);
    player.hand.push(drawn);
    player.calledUno = false;
    if (room.unoCatchableId === player.id) room.unoCatchableId = null;

    const topCard = room.discard[room.discard.length - 1] || null;
    if (canPlayUnoCard(drawn, topCard, room.activeColor, 0, room.settings.stackDrawCards)) {
      room.mustPassOrPlayDrawnId = drawn.id;
      this.pushLog(room, 'uno.log.drewPlayable', { name: player.name });
    } else {
      this.pushLog(room, 'uno.log.drew', { name: player.name });
      this.advanceTurn(room, 1);
    }

    this.notify(room);
    this.scheduleBotIfNeeded(room);
    return {};
  }

  passTurn(code: string, playerId: string): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'playing') return { error: 'INVALID_PHASE' };
    const playerIdx = room.players.findIndex((p) => p.id === playerId);
    if (playerIdx !== room.currentTurnIdx) return { error: 'NOT_YOUR_TURN' };
    if (!room.mustPassOrPlayDrawnId) return { error: 'CANNOT_PASS' };

    const player = room.players[playerIdx];
    this.pushLog(room, 'uno.log.passed', { name: player.name });
    this.advanceTurn(room, 1);
    this.notify(room);
    this.scheduleBotIfNeeded(room);
    return {};
  }

  callUno(code: string, playerId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'playing') return;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;

    if (player.hand.length <= 2) {
      player.calledUno = true;
      if (room.unoCatchableId === player.id) room.unoCatchableId = null;
      this.pushLog(room, 'uno.log.calledUno', { name: player.name });
      this.notify(room);
    } else if (room.unoCatchableId && room.unoCatchableId !== player.id) {
      // Catch opponent who forgot to call UNO!
      const target = room.players.find((p) => p.id === room.unoCatchableId);
      if (target && target.hand.length === 1 && !target.calledUno) {
        target.hand.push(this.drawOneCard(room), this.drawOneCard(room));
        this.pushLog(room, 'uno.log.caughtUno', { catcher: player.name, target: target.name });
        room.unoCatchableId = null;
        this.notify(room);
      }
    }
  }

  private scheduleBotIfNeeded(room: UnoRoom) {
    this.clearBotTimer(room);
    if (room.phase !== 'playing') return;
    const current = room.players[room.currentTurnIdx];
    if (!current || !current.isBot) return;

    room.botTimer = setTimeout(() => {
      this.runBotTurn(room);
    }, 850 + Math.floor(Math.random() * 450));
  }

  private runBotTurn(room: UnoRoom) {
    if (room.phase !== 'playing') return;
    const bot = room.players[room.currentTurnIdx];
    if (!bot || !bot.isBot) return;

    const topCard = room.discard[room.discard.length - 1] || null;
    const playable = room.mustPassOrPlayDrawnId
      ? bot.hand.filter((c) => c.id === room.mustPassOrPlayDrawnId)
      : bot.hand.filter((c) => canPlayUnoCard(c, topCard, room.activeColor, room.pendingDrawCount, room.settings.stackDrawCards));

    if (playable.length === 0) {
      if (room.mustPassOrPlayDrawnId) {
        this.passTurn(room.code, bot.id);
      } else {
        room.lastBotSpeech = {
          id: uid('bs'),
          playerId: bot.id,
          playerName: bot.name,
          key: 'uno.bot.draw',
          ts: Date.now(),
        };
        this.drawCard(room.code, bot.id);
      }
      return;
    }

    // Prefer action/color matching cards, hold wild4 slightly
    const sorted = [...playable].sort((a, b) => {
      const score = (c: UnoCard) => {
        if (c.value === 'draw2' || c.value === 'skip' || c.value === 'reverse') return 3;
        if (c.color === room.activeColor) return 2;
        if (c.value === 'wild') return 1;
        if (c.value === 'wild4') return 0;
        return 1.5;
      };
      return score(b) - score(a);
    });
    const chosen = sorted[0];

    // Pick most common color in bot's hand
    const counts: Record<UnoColor, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
    for (const c of bot.hand) {
      if (c.color !== 'wild') counts[c.color] += 1;
    }
    const bestColor = (COLORS.sort((a, b) => counts[b] - counts[a])[0] || 'red') as UnoColor;

    // Emit expressive localized bot speech line
    if (bot.hand.length === 1) {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.win',
        ts: Date.now(),
      };
    } else if (bot.hand.length === 2 && Math.random() < 0.85) {
      bot.calledUno = true;
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.uno',
        ts: Date.now(),
      };
    } else if (chosen.value === 'wild4') {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.wild4',
        params: { color: bestColor },
        ts: Date.now(),
      };
    } else if (chosen.value === 'wild') {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.wild',
        params: { color: bestColor },
        ts: Date.now(),
      };
    } else if (chosen.value === 'draw2') {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.draw2',
        ts: Date.now(),
      };
    } else if (chosen.value === 'skip') {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.skip',
        ts: Date.now(),
      };
    } else if (chosen.value === 'reverse') {
      room.lastBotSpeech = {
        id: uid('bs'),
        playerId: bot.id,
        playerName: bot.name,
        key: 'uno.bot.reverse',
        ts: Date.now(),
      };
    }

    this.playCard(room.code, bot.id, chosen.id, chosen.color === 'wild' ? bestColor : undefined);
  }

  getClientState(room: UnoRoom, viewerId: string): UnoClientState {
    const me = room.players.find((p) => p.id === viewerId);
    const current = room.players[room.currentTurnIdx];
    return {
      roomCode: room.code,
      sessionId: room.sessionId,
      isPrivate: room.isPrivate,
      phase: room.phase,
      hostId: room.hostId,
      settings: room.settings,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatarId: p.avatarId,
        isBot: p.isBot,
        isHost: p.isHost,
        connected: p.connected,
        cardCount: p.hand.length,
        calledUno: p.calledUno,
        score: p.score,
      })),
      myHand: me ? me.hand : [],
      myId: viewerId,
      topCard: room.discard.length > 0 ? room.discard[room.discard.length - 1] : null,
      activeColor: room.activeColor,
      currentTurnId: room.phase === 'playing' && current ? current.id : null,
      direction: room.direction,
      deckCount: room.deck.length,
      pendingDrawCount: room.pendingDrawCount,
      mustPassOrPlayDrawnId: current?.id === viewerId ? room.mustPassOrPlayDrawnId : null,
      unoCatchableId: room.unoCatchableId,
      winnerId: room.winnerId,
      winnerScoreEarned: room.winnerScoreEarned,
      roundNumber: room.roundNumber,
      logs: room.logs.slice(-18),
      lastBotSpeech: room.lastBotSpeech,
    };
  }
}
