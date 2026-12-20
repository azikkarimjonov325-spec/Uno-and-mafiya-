import crypto from 'node:crypto';
import type {
  MafiaChatMessage,
  MafiaClientState,
  MafiaInspectionRecord,
  MafiaMorningReport,
  MafiaPhase,
  MafiaRole,
  MafiaRoomSettings,
  MafiaTeam,
} from '../src/types/mafia.ts';

interface InternalMafiaPlayer {
  id: string;
  seat: number;
  name: string;
  avatarId: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  alive: boolean;
  role: MafiaRole | null;
  nightTargetId: string | null;
  voteTargetId: string | null;
}

interface MafiaRoom {
  code: string;
  sessionId?: string;
  isPrivate: boolean;
  phase: MafiaPhase;
  hostId: string;
  dayNumber: number;
  phaseEndsAt: number;
  settings: MafiaRoomSettings;
  players: InternalMafiaPlayer[];
  /** Authoritative immutable mapping keyed strictly by unique playerId for this sessionId. */
  rolesByPlayerId: Record<string, MafiaRole>;
  lastDoctorSavedId: string | null;
  inspectionsByDetective: Record<string, MafiaInspectionRecord[]>;
  chat: MafiaChatMessage[];
  lastReport: MafiaMorningReport | null;
  winnerTeam: MafiaTeam | null;
  phaseTimer: ReturnType<typeof setTimeout> | null;
  botTimers: ReturnType<typeof setTimeout>[];
  updatedAt: number;
}

const MAFIA_BOT_NAMES = [
  'Viktor', 'Nargiza', 'Kamol', 'Elena', 'Rustam',
  'Sofiya', 'Bobur', 'Darya', 'Aziz',
];
const BOT_AVATARS = ['spade', 'rose', 'crown', 'azure', 'emerald', 'amber'];

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

export function generateMafiaRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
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

export function getTeamForRole(role: MafiaRole): MafiaTeam {
  return role === 'mafia' || role === 'don' ? 'mafia' : 'town';
}

export function buildRoleDistribution(count: number): MafiaRole[] {
  const roles: MafiaRole[] = [];
  if (count <= 5) {
    roles.push('don', 'doctor', 'detective', 'citizen', 'citizen');
  } else if (count === 6) {
    roles.push('don', 'mafia', 'doctor', 'detective', 'citizen', 'citizen');
  } else if (count === 7) {
    roles.push('don', 'mafia', 'doctor', 'detective', 'citizen', 'citizen', 'citizen');
  } else if (count === 8) {
    roles.push('don', 'mafia', 'mafia', 'doctor', 'detective', 'citizen', 'citizen', 'citizen');
  } else if (count === 9) {
    roles.push('don', 'mafia', 'mafia', 'doctor', 'detective', 'citizen', 'citizen', 'citizen', 'citizen');
  } else {
    roles.push('don', 'mafia', 'mafia', 'doctor', 'detective');
    while (roles.length < count) roles.push('citizen');
  }
  return roles.slice(0, count);
}

const BOT_DAY_LINE_KEYS = [
  'mafia.bot.line1',
  'mafia.bot.line2',
  'mafia.bot.line3',
  'mafia.bot.line4',
  'mafia.bot.line5',
  'mafia.bot.line6',
];

const BOT_MAFIA_NIGHT_KEYS = [
  'mafia.bot.mafiaNight1',
  'mafia.bot.mafiaNight2',
  'mafia.bot.mafiaNight3',
];

export class MafiaEngine {
  rooms = new Map<string, MafiaRoom>();
  private broadcastFn: (room: MafiaRoom) => void;

  constructor(broadcastFn: (room: MafiaRoom) => void) {
    this.broadcastFn = broadcastFn;
  }

  private clearTimers(room: MafiaRoom) {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
  }

  private notify(room: MafiaRoom) {
    room.updatedAt = Date.now();
    this.broadcastFn(room);
  }

  private pushSystem(room: MafiaRoom, key: string, params?: Record<string, string | number>) {
    room.chat.push({
      id: uid('msg'),
      channel: 'system',
      senderId: 'system',
      senderName: 'Narrator',
      text: '',
      key,
      params,
      ts: Date.now(),
    });
    if (room.chat.length > 100) room.chat.splice(0, room.chat.length - 100);
  }

  createRoom(host: { id: string; name: string; avatarId: string }, isPrivate: boolean, botCount = 0): MafiaRoom {
    let code = generateMafiaRoomCode();
    while (this.rooms.has(code)) code = generateMafiaRoomCode();

    const room: MafiaRoom = {
      code,
      isPrivate,
      phase: 'lobby',
      hostId: host.id,
      dayNumber: 0,
      phaseEndsAt: 0,
      settings: {
        maxPlayers: 8,
        nightDurationSec: 25,
        dayDurationSec: 35,
        voteDurationSec: 22,
      },
      players: [
        {
          id: host.id,
          seat: 1,
          name: host.name.slice(0, 24) || 'Player',
          avatarId: host.avatarId || 'spade',
          isBot: false,
          isHost: true,
          connected: true,
          alive: true,
          role: null,
          nightTargetId: null,
          voteTargetId: null,
        },
      ],
      lastDoctorSavedId: null,
      rolesByPlayerId: {},
      inspectionsByDetective: {},
      chat: [],
      lastReport: null,
      winnerTeam: null,
      phaseTimer: null,
      botTimers: [],
      updatedAt: Date.now(),
    };

    const clampedBots = Math.max(0, Math.min(7, botCount));
    for (let i = 0; i < clampedBots; i++) this.addBotInternal(room);

    this.rooms.set(code, room);
    this.pushSystem(room, 'mafia.log.roomCreated', { code });
    this.notify(room);
    return room;
  }

  private addBotInternal(room: MafiaRoom) {
    if (room.players.length >= 10) return;
    const used = new Set(room.players.map((p) => p.name));
    const name = MAFIA_BOT_NAMES.find((n) => !used.has(n)) || `Agent ${room.players.length + 1}`;
    room.players.push({
      id: uid('mbot'),
      seat: room.players.length + 1,
      name,
      avatarId: BOT_AVATARS[room.players.length % BOT_AVATARS.length],
      isBot: true,
      isHost: false,
      connected: true,
      alive: true,
      role: null,
      nightTargetId: null,
      voteTargetId: null,
    });
  }

  joinRoom(code: string, player: { id: string; name: string; avatarId: string }): MafiaRoom | { error: string } {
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
      seat: room.players.length + 1,
      name: player.name.slice(0, 24) || 'Player',
      avatarId: player.avatarId || 'spade',
      isBot: false,
      isHost: false,
      connected: true,
      alive: true,
      role: null,
      nightTargetId: null,
      voteTargetId: null,
    });
    this.pushSystem(room, 'mafia.log.playerJoined', { name: player.name });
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
      room.players.forEach((p, i) => {
        p.seat = i + 1;
      });
      if (leaving.isHost) {
        const nextHuman = room.players.find((p) => !p.isBot);
        if (nextHuman) {
          nextHuman.isHost = true;
          room.hostId = nextHuman.id;
        } else {
          this.clearTimers(room);
          this.rooms.delete(room.code);
          return;
        }
      }
      this.notify(room);
    } else {
      room.players[idx].connected = false;
      const anyHuman = room.players.some((p) => !p.isBot && p.connected);
      if (!anyHuman) this.clearTimers(room);
      this.notify(room);
    }
  }

  addBot(code: string, requesterId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'lobby' || room.hostId !== requesterId) return;
    if (room.players.length >= Math.max(room.settings.maxPlayers, 6) && room.players.length >= 10) return;
    this.addBotInternal(room);
    if (room.players.length > room.settings.maxPlayers) room.settings.maxPlayers = room.players.length;
    this.notify(room);
  }

  removeBot(code: string, requesterId: string, botId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.phase !== 'lobby' || room.hostId !== requesterId) return;
    const idx = room.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx >= 0) {
      room.players.splice(idx, 1);
      room.players.forEach((p, i) => {
        p.seat = i + 1;
      });
      this.notify(room);
    }
  }

  private validateRoleAssignments(
    playerIds: string[],
    assignments?: Record<string, MafiaRole>,
  ): Record<string, MafiaRole> | null {
    if (!assignments) return null;
    const expected = buildRoleDistribution(playerIds.length).sort();
    const assignedList: MafiaRole[] = [];
    const cleaned: Record<string, MafiaRole> = {};
    const validRoles = new Set<MafiaRole>(['don', 'mafia', 'doctor', 'detective', 'citizen']);
    for (const id of playerIds) {
      const r = assignments[id];
      if (!r || !validRoles.has(r)) return null;
      cleaned[id] = r;
      assignedList.push(r);
    }
    const sortedAssigned = [...assignedList].sort();
    if (sortedAssigned.length !== expected.length) return null;
    for (let i = 0; i < expected.length; i++) {
      if (sortedAssigned[i] !== expected[i]) return null;
    }
    return cleaned;
  }

  syncRoomFromFirestore(opts: {
    code: string;
    sessionId?: string;
    hostId: string;
    isPrivate: boolean;
    maxPlayers: number;
    roster: { id: string; name: string; avatarId: string; isBot?: boolean }[];
    roleAssignments?: Record<string, MafiaRole>;
  }): { room: MafiaRoom; alreadyStartedSession: boolean } {
    const code = opts.code.toUpperCase();
    let room = this.rooms.get(code);
    if (!room) {
      room = {
        code,
        sessionId: opts.sessionId,
        isPrivate: opts.isPrivate,
        phase: 'lobby',
        hostId: opts.hostId,
        dayNumber: 0,
        phaseEndsAt: 0,
        settings: {
          maxPlayers: Math.max(4, Math.min(10, opts.maxPlayers || 8)),
          nightDurationSec: 25,
          dayDurationSec: 35,
          voteDurationSec: 22,
        },
        players: [],
        rolesByPlayerId: {},
        lastDoctorSavedId: null,
        inspectionsByDetective: {},
        chat: [],
        lastReport: null,
        winnerTeam: null,
        phaseTimer: null,
        botTimers: [],
        updatedAt: Date.now(),
      };
      this.rooms.set(code, room);
    }

    // If this exact shared sessionId is already running or finished, NEVER regenerate roles or reset players.
    if (opts.sessionId && room.sessionId === opts.sessionId && room.phase !== 'lobby') {
      let changed = false;
      for (const r of opts.roster) {
        const existing = room.players.find((p) => p.id === r.id);
        if (existing) {
          if (!existing.connected) {
            existing.connected = true;
            changed = true;
          }
          const nextName = r.name.slice(0, 24) || existing.name;
          if (existing.name !== nextName) {
            existing.name = nextName;
            changed = true;
          }
          // Restore immutable role strictly from rolesByPlayerId map
          if (room.rolesByPlayerId[existing.id] && existing.role !== room.rolesByPlayerId[existing.id]) {
            existing.role = room.rolesByPlayerId[existing.id];
            changed = true;
          }
        }
      }
      if (changed) this.notify(room);
      return { room, alreadyStartedSession: true };
    }

    // New shared sessionId (e.g., fresh start or Play Again): reset to lobby with canonical player order
    const isNewSession = Boolean(opts.sessionId && room.sessionId !== opts.sessionId);
    if (isNewSession) {
      this.clearTimers(room);
      room.phase = 'lobby';
      room.sessionId = opts.sessionId;
      room.rolesByPlayerId = {};
    }

    room.hostId = opts.hostId;
    room.isPrivate = opts.isPrivate;

    if (room.phase === 'lobby') {
      const seen = new Set<string>();
      room.players = [];
      for (const r of opts.roster.slice(0, 10)) {
        if (!r.id || seen.has(r.id)) continue;
        seen.add(r.id);
        room.players.push({
          id: r.id,
          seat: room.players.length + 1,
          name: r.name.slice(0, 24) || 'Player',
          avatarId: r.avatarId || 'spade',
          isBot: Boolean(r.isBot) || r.id.startsWith('bot_'),
          isHost: !r.isBot && r.id === opts.hostId,
          connected: true,
          alive: true,
          role: null,
          nightTargetId: null,
          voteTargetId: null,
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
    opts?: { bypassHostCheck?: boolean; roleAssignments?: Record<string, MafiaRole> },
  ): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'ROOM_NOT_FOUND' };
    if (!opts?.bypassHostCheck && room.hostId !== requesterId) return { error: 'NOT_HOST' };

    if (allowFillBots) {
      while (room.players.length < 6) {
        this.addBotInternal(room);
      }
    } else if (room.players.length < 4) {
      return { error: 'NOT_ENOUGH_PLAYERS' };
    }

    // Never regenerate roles if already assigned for an active session
    if (room.phase !== 'lobby' && Object.keys(room.rolesByPlayerId).length === room.players.length) {
      return {};
    }

    this.clearTimers(room);
    const playerIds = room.players.map((p) => p.id);
    const validatedMap = this.validateRoleAssignments(playerIds, opts?.roleAssignments);

    let assignedById: Record<string, MafiaRole>;
    if (validatedMap) {
      assignedById = validatedMap;
    } else {
      const shuffledRoles = shuffle(buildRoleDistribution(room.players.length));
      assignedById = {};
      playerIds.forEach((pid, i) => {
        assignedById[pid] = shuffledRoles[i];
      });
    }

    room.rolesByPlayerId = { ...assignedById };
    room.players.forEach((p, i) => {
      p.role = assignedById[p.id];
      p.alive = true;
      p.nightTargetId = null;
      p.voteTargetId = null;
      p.seat = i + 1;
    });

    room.dayNumber = 1;
    room.lastDoctorSavedId = null;
    room.inspectionsByDetective = {};
    room.lastReport = null;
    room.winnerTeam = null;
    room.chat = [];
    this.pushSystem(room, 'mafia.log.rolesDealt');

    this.enterPhase(room, 'role_reveal', 6000);
    return {};
  }

  advancePhaseNow(code: string, requesterId: string) {
    const room = this.rooms.get(code.toUpperCase());
    if (!room || room.hostId !== requesterId) return;
    if (room.phase === 'role_reveal') this.enterNight(room);
    else if (room.phase === 'morning') this.enterPhase(room, 'day_discussion', room.settings.dayDurationSec * 1000);
    else if (room.phase === 'day_discussion') this.enterVoting(room);
    else if (room.phase === 'elimination') this.enterNight(room);
  }

  private enterPhase(room: MafiaRoom, phase: MafiaPhase, durationMs: number) {
    this.clearTimers(room);
    room.phase = phase;
    room.phaseEndsAt = durationMs > 0 ? Date.now() + durationMs : 0;

    if (phase === 'day_discussion') {
      this.pushSystem(room, 'mafia.log.discussionStarted', { day: room.dayNumber });
      this.scheduleBotDiscussion(room);
    }

    this.notify(room);

    if (durationMs > 0) {
      room.phaseTimer = setTimeout(() => {
        if (phase === 'role_reveal') this.enterNight(room);
        else if (phase === 'morning') this.enterPhase(room, 'day_discussion', room.settings.dayDurationSec * 1000);
        else if (phase === 'day_discussion') this.enterVoting(room);
        else if (phase === 'night') this.resolveNight(room);
        else if (phase === 'day_voting') this.resolveVoting(room);
        else if (phase === 'elimination') this.enterNight(room);
      }, durationMs);
    }
  }

  private enterNight(room: MafiaRoom) {
    if (this.checkWin(room)) return;
    for (const p of room.players) {
      p.nightTargetId = null;
      p.voteTargetId = null;
    }
    this.pushSystem(room, 'mafia.log.nightStarted', { day: room.dayNumber });
    this.enterPhase(room, 'night', room.settings.nightDurationSec * 1000);
    this.scheduleBotNightActions(room);
  }

  private enterVoting(room: MafiaRoom) {
    for (const p of room.players) p.voteTargetId = null;
    this.pushSystem(room, 'mafia.log.votingStarted', { day: room.dayNumber });
    this.enterPhase(room, 'day_voting', room.settings.voteDurationSec * 1000);
    this.scheduleBotVotes(room);
  }

  submitNightAction(code: string, playerId: string, targetId: string): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'ROOM_NOT_FOUND' };
    if (room.phase !== 'night') return { error: 'INVALID_PHASE' };
    const actor = room.players.find((p) => p.id === playerId);
    if (!actor) return { error: 'PLAYER_NOT_FOUND' };
    if (!actor.alive) return { error: 'PLAYER_ELIMINATED' };
    if (!actor.role || actor.role === 'citizen') return { error: 'ROLE_CANNOT_ACT' };
    if (actor.nightTargetId !== null) return { error: 'ALREADY_ACTED' };

    const target = room.players.find((p) => p.id === targetId && p.alive);
    if (!target) return { error: 'INVALID_TARGET' };

    if ((actor.role === 'mafia' || actor.role === 'don') && target.role && getTeamForRole(target.role) === 'mafia') {
      return { error: 'ILLEGAL_MOVE' };
    }
    if (actor.role === 'doctor' && room.lastDoctorSavedId === target.id) {
      return { error: 'ILLEGAL_MOVE' };
    }
    if (actor.role === 'detective' && target.id === actor.id) {
      return { error: 'ILLEGAL_MOVE' };
    }

    actor.nightTargetId = target.id;
    this.notify(room);

    // Check if all alive actors with night actions have submitted
    const actorsNeeded = room.players.filter((p) => p.alive && p.role && p.role !== 'citizen');
    if (actorsNeeded.every((p) => p.nightTargetId !== null)) {
      this.clearTimers(room);
      room.phaseTimer = setTimeout(() => this.resolveNight(room), 650);
    }
    return {};
  }

  private scheduleBotNightActions(room: MafiaRoom) {
    const aliveBots = room.players.filter((p) => p.alive && p.isBot && p.role && p.role !== 'citizen');
    let mafiaWhispered = false;
    for (const bot of aliveBots) {
      const t = setTimeout(() => {
        if (room.phase !== 'night' || !bot.alive) return;
        const alive = room.players.filter((p) => p.alive);
        let pool: InternalMafiaPlayer[] = [];
        if (bot.role === 'mafia' || bot.role === 'don') {
          pool = alive.filter((p) => p.role && getTeamForRole(p.role) !== 'mafia');
          if (!mafiaWhispered && Math.random() < 0.75) {
            mafiaWhispered = true;
            const key = BOT_MAFIA_NIGHT_KEYS[Math.floor(Math.random() * BOT_MAFIA_NIGHT_KEYS.length)];
            room.chat.push({
              id: uid('msg'),
              channel: 'mafia',
              senderId: bot.id,
              senderName: bot.name,
              text: '',
              key,
              ts: Date.now(),
            });
            this.notify(room);
          }
        } else if (bot.role === 'doctor') {
          pool = alive.filter((p) => p.id !== room.lastDoctorSavedId);
        } else if (bot.role === 'detective') {
          const checked = new Set((room.inspectionsByDetective[bot.id] || []).map((r) => r.targetId));
          pool = alive.filter((p) => p.id !== bot.id && !checked.has(p.id));
          if (pool.length === 0) pool = alive.filter((p) => p.id !== bot.id);
        }
        if (pool.length > 0) {
          const pick = pool[Math.floor(Math.random() * pool.length)];
          this.submitNightAction(room.code, bot.id, pick.id);
        }
      }, 1200 + Math.floor(Math.random() * 2500));
      room.botTimers.push(t);
    }
  }

  private resolveNight(room: MafiaRoom) {
    if (room.phase !== 'night') return;
    this.clearTimers(room);

    // Mafia target: Don breaks ties / chooses first if alive
    const mafiaActors = room.players.filter(
      (p) => p.alive && (p.role === 'mafia' || p.role === 'don') && p.nightTargetId,
    );
    let killTargetId: string | null = null;
    if (mafiaActors.length > 0) {
      const don = mafiaActors.find((p) => p.role === 'don' && p.nightTargetId);
      if (don && don.nightTargetId) {
        killTargetId = don.nightTargetId;
      } else {
        const tally: Record<string, number> = {};
        for (const m of mafiaActors) {
          if (m.nightTargetId) tally[m.nightTargetId] = (tally[m.nightTargetId] || 0) + 1;
        }
        killTargetId = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      }
    }

    // Doctor heal
    const doc = room.players.find((p) => p.alive && p.role === 'doctor');
    const savedId = doc?.nightTargetId || null;
    room.lastDoctorSavedId = savedId;

    // Detective inspection
    const detective = room.players.find((p) => p.alive && p.role === 'detective');
    if (detective && detective.nightTargetId) {
      const inspected = room.players.find((p) => p.id === detective.nightTargetId);
      if (inspected && inspected.role) {
        const arr = room.inspectionsByDetective[detective.id] || [];
        arr.push({
          targetId: inspected.id,
          targetName: inspected.name,
          isMafia: inspected.role === 'mafia' || inspected.role === 'don',
          nightNumber: room.dayNumber,
        });
        room.inspectionsByDetective[detective.id] = arr;
      }
    }

    let killedPlayer: InternalMafiaPlayer | null = null;
    let savedByDoctor = false;

    if (killTargetId) {
      if (killTargetId === savedId) {
        savedByDoctor = true;
      } else {
        const victim = room.players.find((p) => p.id === killTargetId && p.alive);
        if (victim) {
          victim.alive = false;
          killedPlayer = victim;
        }
      }
    }

    room.lastReport = {
      killedPlayerId: killedPlayer?.id || null,
      killedPlayerName: killedPlayer?.name || null,
      killedRole: killedPlayer?.role || null,
      savedByDoctor,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      eliminatedRole: null,
      wasTie: false,
      wasSkipped: false,
    };

    if (killedPlayer) {
      this.pushSystem(room, 'mafia.log.morningKilled', { name: killedPlayer.name });
    } else if (savedByDoctor) {
      this.pushSystem(room, 'mafia.log.morningSaved');
    } else {
      this.pushSystem(room, 'mafia.log.morningCalm');
    }

    if (this.checkWin(room)) return;
    this.enterPhase(room, 'morning', 5000);
  }

  private scheduleBotDiscussion(room: MafiaRoom) {
    const aliveBots = room.players.filter((p) => p.alive && p.isBot);
    const chosenBots = shuffle(aliveBots).slice(0, Math.min(3, aliveBots.length));
    chosenBots.forEach((bot, idx) => {
      const t = setTimeout(() => {
        if (room.phase !== 'day_discussion' || !bot.alive) return;
        let key = BOT_DAY_LINE_KEYS[Math.floor(Math.random() * BOT_DAY_LINE_KEYS.length)];
        let params: Record<string, string | number> | undefined;
        if (bot.role === 'detective') {
          const found = (room.inspectionsByDetective[bot.id] || []).find((r) => {
            const target = room.players.find((p) => p.id === r.targetId);
            return r.isMafia && target?.alive;
          });
          if (found) {
            key = 'mafia.bot.detectiveClue';
            params = { name: found.targetName };
          }
        }
        room.chat.push({
          id: uid('msg'),
          channel: 'public',
          senderId: bot.id,
          senderName: bot.name,
          text: '',
          key,
          params,
          ts: Date.now(),
        });
        this.notify(room);
      }, 2200 + idx * 3200 + Math.floor(Math.random() * 1400));
      room.botTimers.push(t);
    });
  }

  submitVote(code: string, playerId: string, targetId: string | 'skip'): { error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'ROOM_NOT_FOUND' };
    if (room.phase !== 'day_voting') return { error: 'INVALID_PHASE' };
    const voter = room.players.find((p) => p.id === playerId);
    if (!voter) return { error: 'PLAYER_NOT_FOUND' };
    if (!voter.alive) return { error: 'PLAYER_ELIMINATED' };
    if (voter.voteTargetId !== null) return { error: 'ALREADY_VOTED' };

    if (targetId !== 'skip') {
      const target = room.players.find((p) => p.id === targetId && p.alive);
      if (!target || target.id === voter.id) return { error: 'INVALID_TARGET' };
    }

    voter.voteTargetId = targetId;
    this.notify(room);

    const alive = room.players.filter((p) => p.alive);
    if (alive.every((p) => p.voteTargetId !== null)) {
      this.clearTimers(room);
      room.phaseTimer = setTimeout(() => this.resolveVoting(room), 650);
    }
    return {};
  }

  private scheduleBotVotes(room: MafiaRoom) {
    const aliveBots = room.players.filter((p) => p.alive && p.isBot);
    for (const bot of aliveBots) {
      const t = setTimeout(() => {
        if (room.phase !== 'day_voting' || !bot.alive) return;
        const candidates = room.players.filter((p) => p.alive && p.id !== bot.id);
        let pickId: string | 'skip' = 'skip';

        if (bot.role === 'detective') {
          const found = (room.inspectionsByDetective[bot.id] || []).find((r) => {
            const target = room.players.find((p) => p.id === r.targetId);
            return r.isMafia && target?.alive;
          });
          if (found) pickId = found.targetId;
        } else if (bot.role === 'mafia' || bot.role === 'don') {
          const town = candidates.filter((p) => p.role && getTeamForRole(p.role) !== 'mafia');
          if (town.length > 0) pickId = town[Math.floor(Math.random() * town.length)].id;
        }

        if (pickId === 'skip' && candidates.length > 0 && Math.random() < 0.78) {
          pickId = candidates[Math.floor(Math.random() * candidates.length)].id;
        }
        this.submitVote(room.code, bot.id, pickId);
      }, 1500 + Math.floor(Math.random() * 3000));
      room.botTimers.push(t);
    }
  }

  private resolveVoting(room: MafiaRoom) {
    if (room.phase !== 'day_voting') return;
    this.clearTimers(room);

    const alive = room.players.filter((p) => p.alive);
    const tally: Record<string, number> = {};
    for (const p of alive) {
      if (p.voteTargetId && p.voteTargetId !== 'skip') {
        tally[p.voteTargetId] = (tally[p.voteTargetId] || 0) + 1;
      }
    }

    const entries = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    let eliminated: InternalMafiaPlayer | null = null;
    let wasTie = false;
    let wasSkipped = false;

    if (entries.length === 0) {
      wasSkipped = true;
    } else if (entries.length > 1 && entries[0][1] === entries[1][1]) {
      wasTie = true;
    } else {
      const topId = entries[0][0];
      const skipCount = alive.filter((p) => p.voteTargetId === 'skip').length;
      if (skipCount >= entries[0][1]) {
        wasSkipped = true;
      } else {
        eliminated = room.players.find((p) => p.id === topId && p.alive) || null;
        if (eliminated) eliminated.alive = false;
      }
    }

    room.lastReport = {
      killedPlayerId: null,
      killedPlayerName: null,
      killedRole: null,
      savedByDoctor: false,
      eliminatedPlayerId: eliminated?.id || null,
      eliminatedPlayerName: eliminated?.name || null,
      eliminatedRole: eliminated?.role || null,
      wasTie,
      wasSkipped,
    };

    if (eliminated) {
      this.pushSystem(room, 'mafia.log.eliminated', { name: eliminated.name });
    } else if (wasTie) {
      this.pushSystem(room, 'mafia.log.voteTie');
    } else {
      this.pushSystem(room, 'mafia.log.voteSkipped');
    }

    room.dayNumber += 1;
    if (this.checkWin(room)) return;
    this.enterPhase(room, 'elimination', 5000);
  }

  private checkWin(room: MafiaRoom): boolean {
    const alive = room.players.filter((p) => p.alive);
    const aliveMafia = alive.filter((p) => p.role && getTeamForRole(p.role) === 'mafia').length;
    const aliveTown = alive.length - aliveMafia;

    if (aliveMafia === 0) {
      room.winnerTeam = 'town';
      room.phase = 'finished';
      room.phaseEndsAt = 0;
      this.clearTimers(room);
      this.pushSystem(room, 'mafia.log.townWins');
      this.notify(room);
      return true;
    }
    if (aliveMafia >= aliveTown) {
      room.winnerTeam = 'mafia';
      room.phase = 'finished';
      room.phaseEndsAt = 0;
      this.clearTimers(room);
      this.pushSystem(room, 'mafia.log.mafiaWins');
      this.notify(room);
      return true;
    }
    return false;
  }

  sendChat(code: string, playerId: string, text: string, channel: 'public' | 'mafia') {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return;
    const clean = text.trim().slice(0, 220);
    if (!clean) return;
    const sender = room.players.find((p) => p.id === playerId);
    if (!sender) return;

    if (channel === 'mafia') {
      if (room.phase !== 'night' || !sender.alive || !sender.role || getTeamForRole(sender.role) !== 'mafia') return;
    } else if (room.phase !== 'lobby' && (!sender.alive || room.phase === 'night')) {
      return;
    }

    room.chat.push({
      id: uid('msg'),
      channel,
      senderId: sender.id,
      senderName: sender.name,
      text: clean,
      ts: Date.now(),
    });
    if (room.chat.length > 100) room.chat.splice(0, room.chat.length - 100);
    this.notify(room);
  }

  getClientState(room: MafiaRoom, viewerId: string): MafiaClientState {
    const me = room.players.find((p) => p.id === viewerId);
    const myRole = me?.role || null;
    const myTeam = myRole ? getTeamForRole(myRole) : null;
    const isFinished = room.phase === 'finished';

    // Tally visible votes during voting
    const voteCounts: Record<string, number> = {};
    if (room.phase === 'day_voting') {
      for (const p of room.players) {
        if (p.alive && p.voteTargetId && p.voteTargetId !== 'skip') {
          voteCounts[p.voteTargetId] = (voteCounts[p.voteTargetId] || 0) + 1;
        }
      }
    }

    const mafiaNightProposals: Record<string, string> = {};
    if (myTeam === 'mafia' && room.phase === 'night') {
      for (const p of room.players) {
        if (p.alive && p.role && getTeamForRole(p.role) === 'mafia' && p.nightTargetId) {
          mafiaNightProposals[p.id] = p.nightTargetId;
        }
      }
    }

    const roleCounts: Record<MafiaRole, number> = {
      don: 0,
      mafia: 0,
      doctor: 0,
      detective: 0,
      citizen: 0,
    };
    const previewRoles = room.phase === 'lobby'
      ? buildRoleDistribution(Math.max(6, room.players.length))
      : room.players.map((p) => p.role).filter(Boolean) as MafiaRole[];
    for (const r of previewRoles) roleCounts[r] += 1;

    return {
      roomCode: room.code,
      sessionId: room.sessionId,
      isPrivate: room.isPrivate,
      phase: room.phase,
      hostId: room.hostId,
      dayNumber: room.dayNumber,
      phaseEndsAt: room.phaseEndsAt,
      settings: room.settings,
      players: room.players.map((p) => {
        const canSeeRole =
          isFinished ||
          !p.alive ||
          p.id === viewerId ||
          (myTeam === 'mafia' && p.role !== null && getTeamForRole(p.role) === 'mafia');
        return {
          id: p.id,
          seat: p.seat,
          name: p.name,
          avatarId: p.avatarId,
          isBot: p.isBot,
          isHost: p.isHost,
          connected: p.connected,
          alive: p.alive,
          hasVoted: p.voteTargetId !== null,
          actionSubmitted: p.nightTargetId !== null,
          revealedRole: canSeeRole ? p.role : null,
          votesReceived: voteCounts[p.id] || 0,
        };
      }),
      myId: viewerId,
      myRole,
      myTeam,
      myNightTargetId: me?.nightTargetId || null,
      myVoteTargetId: me?.voteTargetId || null,
      lastDoctorSavedId: myRole === 'doctor' ? room.lastDoctorSavedId : null,
      mafiaNightProposals,
      inspections: myRole === 'detective' ? room.inspectionsByDetective[viewerId] || [] : [],
      chat: room.chat.filter((m) => m.channel !== 'mafia' || myTeam === 'mafia' || isFinished),
      lastReport: room.lastReport,
      winnerTeam: room.winnerTeam,
      roleCounts,
    };
  }
}
