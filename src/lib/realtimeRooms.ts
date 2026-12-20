import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { GameType, PlayerIdentity } from '../types/hub';
import type { MafiaRole, MafiaTeam } from '../types/mafia';

export type RoomStatus = 'lobby' | 'playing' | 'finished';
export type ConnectionStatus = 'online' | 'away' | 'offline';

export interface RoomPlayerSnapshot {
  playerId: string;
  name: string;
  avatarId: string;
  isHost: boolean;
  isBot?: boolean;
}

export interface RoomInitialState {
  phase: string;
  gameMode: 'online';
  firstTurnId?: string;
  activeColor?: 'red' | 'blue' | 'green' | 'yellow';
  direction?: 1 | -1;
  roundNumber?: number;
  dayNumber?: number;
}

export interface RealtimeRoomMeta {
  code: string;
  gameType: GameType;
  isPrivate: boolean;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  maxPlayers: number;
  minPlayers: number;
  playerCount: number;
  stackDrawCards?: boolean;
  nightDurationSec?: number;
  dayDurationSec?: number;
  voteDurationSec?: number;
  sessionId?: string;
  gameMode?: 'online';
  playerOrder?: string[];
  playersSnapshot?: RoomPlayerSnapshot[];
  initialState?: RoomInitialState;
  startedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RealtimeRoomPlayer {
  playerId: string;
  name: string;
  avatarId: string;
  isHost: boolean;
  isBot?: boolean;
  ready: boolean;
  alive?: boolean;
  hasVoted?: boolean;
  actionSubmitted?: boolean;
  revealedRole?: MafiaRole | null;
  status: ConnectionStatus;
  lastSeenMs: number;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

const UNO_BOT_NAMES = ['Sardor Bot', 'Alina Bot', 'Jasur Bot', 'Malika Bot', 'Timur Bot', 'Dina Bot'];
const MAFIA_BOT_NAMES = ['Viktor Bot', 'Nargiza Bot', 'Kamol Bot', 'Elena Bot', 'Rustam Bot', 'Sofiya Bot', 'Bobur Bot', 'Darya Bot', 'Aziz Bot'];
const BOT_AVATARS = ['azure', 'rose', 'emerald', 'amber', 'spade', 'crown'];

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_AVATARS = new Set(['crown', 'spade', 'rose', 'emerald', 'azure', 'amber']);

function colFor(gameType: GameType): string {
  return gameType === 'uno' ? 'uno_rooms' : 'mafia_rooms';
}

function makeCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return out;
}

function safeName(raw: string): string {
  const s = raw.trim().slice(0, 24);
  return s.length > 0 ? s : 'Player';
}

function safeAvatar(raw: string): string {
  return ALLOWED_AVATARS.has(raw) ? raw : 'crown';
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

/** Create a unique real-time room inside Firestore (UNO and MAFIA stay strictly separate). */
export async function createRealtimeRoom(
  gameType: GameType,
  host: PlayerIdentity,
  opts: { isPrivate: boolean; stackDrawCards?: boolean; maxPlayers?: number },
): Promise<RealtimeRoomMeta> {
  const colName = colFor(gameType);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const roomRef = doc(db, colName, code);
    const hostPlayerRef = doc(db, colName, code, 'players', host.id);

    try {
      const created = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (snap.exists()) return null;

        const nowMs = Date.now();
        const baseMeta: RealtimeRoomMeta =
          gameType === 'uno'
            ? {
                code,
                gameType: 'uno',
                isPrivate: Boolean(opts.isPrivate),
                hostId: host.id,
                hostName: safeName(host.name),
                status: 'lobby',
                maxPlayers: Math.min(4, Math.max(2, opts.maxPlayers || 4)),
                minPlayers: 2,
                playerCount: 1,
                stackDrawCards: opts.stackDrawCards !== false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }
            : {
                code,
                gameType: 'mafia',
                isPrivate: Boolean(opts.isPrivate),
                hostId: host.id,
                hostName: safeName(host.name),
                status: 'lobby',
                maxPlayers: Math.min(10, Math.max(4, opts.maxPlayers || 8)),
                minPlayers: 4,
                playerCount: 1,
                nightDurationSec: 25,
                dayDurationSec: 35,
                voteDurationSec: 22,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };

        tx.set(roomRef, baseMeta);
        tx.set(hostPlayerRef, {
          playerId: host.id,
          name: safeName(host.name),
          avatarId: safeAvatar(host.avatarId),
          isHost: true,
          ready: true,
          status: 'online',
          lastSeenMs: nowMs,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return baseMeta;
      });

      if (created) return created;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${colName}/${code}`);
    }
  }
  throw new Error('ROOM_CODE_COLLISION');
}

export type JoinRoomError =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'GAME_ALREADY_STARTED'
  | 'DUPLICATE_PLAYER';

/** Atomically join a real-time room, blocking duplicate players, full rooms, and started matches. */
export async function joinRealtimeRoom(
  gameType: GameType,
  rawCode: string,
  player: PlayerIdentity,
): Promise<{ ok: true; room: RealtimeRoomMeta } | { ok: false; error: JoinRoomError }> {
  const code = normalizeRoomCode(rawCode);
  if (code.length !== 6) return { ok: false, error: 'ROOM_NOT_FOUND' };

  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const playerRef = doc(db, colName, code, 'players', player.id);

  try {
    return await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return { ok: false as const, error: 'ROOM_NOT_FOUND' as const };

      const room = roomSnap.data() as RealtimeRoomMeta;
      const existingPlayerSnap = await tx.get(playerRef);

      if (existingPlayerSnap.exists()) {
        // Player already present in this room — allow seamless reconnect if offline, else block duplicate
        const existing = existingPlayerSnap.data() as RealtimeRoomPlayer;
        if (existing.status === 'online' && Date.now() - existing.lastSeenMs < 15000) {
          return { ok: false as const, error: 'DUPLICATE_PLAYER' as const };
        }
        tx.update(playerRef, {
          name: safeName(player.name),
          avatarId: safeAvatar(player.avatarId),
          status: 'online',
          lastSeenMs: Date.now(),
          updatedAt: serverTimestamp(),
        });
        return { ok: true as const, room };
      }

      if (room.status !== 'lobby') {
        return { ok: false as const, error: 'GAME_ALREADY_STARTED' as const };
      }
      if (room.playerCount >= room.maxPlayers) {
        return { ok: false as const, error: 'ROOM_FULL' as const };
      }

      tx.set(playerRef, {
        playerId: player.id,
        name: safeName(player.name),
        avatarId: safeAvatar(player.avatarId),
        isHost: false,
        ready: false,
        status: 'online',
        lastSeenMs: Date.now(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(roomRef, {
        playerCount: room.playerCount + 1,
        updatedAt: serverTimestamp(),
      });

      return { ok: true as const, room: { ...room, playerCount: room.playerCount + 1 } };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${colName}/${code}`);
  }
}

export async function togglePlayerReady(
  gameType: GameType,
  code: string,
  playerId: string,
  ready: boolean,
): Promise<void> {
  const colName = colFor(gameType);
  const path = `${colName}/${code}/players/${playerId}`;
  try {
    await updateDoc(doc(db, colName, code, 'players', playerId), {
      ready: Boolean(ready),
      lastSeenMs: Date.now(),
      status: 'online',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlayerPresence(
  gameType: GameType,
  code: string,
  playerId: string,
  status: ConnectionStatus,
): Promise<void> {
  const colName = colFor(gameType);
  try {
    await updateDoc(doc(db, colName, code, 'players', playerId), {
      status,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal best-effort heartbeat
  }
}

export async function updateUnoRoomStackRule(
  code: string,
  stackDrawCards: boolean,
): Promise<void> {
  const path = `uno_rooms/${code}`;
  try {
    await updateDoc(doc(db, 'uno_rooms', code), {
      stackDrawCards: Boolean(stackDrawCards),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setRealtimeRoomStatus(
  gameType: GameType,
  code: string,
  status: RoomStatus,
): Promise<void> {
  const colName = colFor(gameType);
  const path = `${colName}/${code}`;
  try {
    await updateDoc(doc(db, colName, code), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function generateSessionId(gameType: GameType): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${gameType}_${rand}`;
}

/**
 * Atomically start an online UNO or MAFIA match inside Firestore.
 * Writes status="playing", a unique shared sessionId, canonical playerOrder,
 * playersSnapshot, gameMode, and initialState so both host and guest transition
 * together in real time without refreshing.
 */
export async function startOnlineGameSession(
  gameType: GameType,
  code: string,
  hostId: string,
  players: RealtimeRoomPlayer[],
  opts?: { allowRestart?: boolean },
): Promise<RealtimeRoomMeta | null> {
  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const path = `${colName}/${code}`;

  const activeOrdered = [...players]
    .filter((p) => p.isBot || p.status !== 'offline')
    .sort((a, b) => (a.isHost === b.isHost ? a.playerId.localeCompare(b.playerId) : a.isHost ? -1 : 1));

  const playerOrder = activeOrdered.map((p) => p.playerId);
  const playersSnapshot: RoomPlayerSnapshot[] = activeOrdered.map((p) => ({
    playerId: p.playerId,
    name: safeName(p.name),
    avatarId: safeAvatar(p.avatarId),
    isHost: p.playerId === hostId,
    isBot: Boolean(p.isBot),
  }));

  const sessionId = generateSessionId(gameType);
  const unoColors: Array<'red' | 'blue' | 'green' | 'yellow'> = ['red', 'blue', 'green', 'yellow'];
  const initialState: RoomInitialState =
    gameType === 'uno'
      ? {
          phase: 'playing',
          gameMode: 'online',
          firstTurnId: playerOrder[0],
          activeColor: unoColors[Math.floor(Math.random() * unoColors.length)],
          direction: 1,
          roundNumber: 1,
        }
      : {
          phase: 'role_reveal',
          gameMode: 'online',
          firstTurnId: playerOrder[0],
          dayNumber: 1,
        };

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const room = snap.data() as RealtimeRoomMeta;
      if (room.hostId !== hostId) return null;
      if (playersSnapshot.length < room.minPlayers) return null;
      if (!opts?.allowRestart && room.status === 'playing' && room.sessionId) {
        // Prevent duplicate start initialization if already playing
        return room;
      }

      const patch = {
        status: 'playing' as const,
        gameMode: 'online' as const,
        sessionId,
        playerOrder,
        playersSnapshot,
        initialState,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.update(roomRef, patch);
      return {
        ...room,
        status: 'playing',
        gameMode: 'online',
        sessionId,
        playerOrder,
        playersSnapshot,
        initialState,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function buildMafiaRoleList(count: number): MafiaRole[] {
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

export function getMafiaTeam(role: MafiaRole): MafiaTeam {
  return role === 'don' || role === 'mafia' ? 'mafia' : 'town';
}

/**
 * Assign exactly one valid role per unique playerId (never by display name or array position).
 */
export function assignMafiaRolesByPlayerId(playerIds: string[]): Record<string, MafiaRole> {
  const uniqueIds = [...new Set(playerIds.filter(Boolean))];
  const roles = buildMafiaRoleList(uniqueIds.length);
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }
  const map: Record<string, MafiaRole> = {};
  uniqueIds.forEach((pid, idx) => {
    map[pid] = roles[idx];
  });
  return map;
}

/**
 * Atomically start a Mafia online match in Firestore:
 * 1. Assigns every unique playerId exactly one valid role.
 * 2. Writes immutable per-player secret role docs at /mafia_rooms/{code}/sessions/{sessionId}/roles/{playerId}.
 * 3. Resets public player statuses (alive=true, hasVoted=false, actionSubmitted=false, revealedRole=null).
 * 4. Updates /mafia_rooms/{code} status='playing' with shared sessionId and canonical playerOrder.
 * Returns both the updated room meta and the role map (held in memory by the host ONLY to seed the authoritative server engine).
 */
export async function startMafiaMatchWithRoles(
  code: string,
  hostId: string,
  players: RealtimeRoomPlayer[],
  opts?: { allowRestart?: boolean },
): Promise<{ room: RealtimeRoomMeta; roleAssignments: Record<string, MafiaRole> } | null> {
  const roomRef = doc(db, 'mafia_rooms', code);
  const path = `mafia_rooms/${code}`;

  // Deduplicate strictly by unique playerId
  const seen = new Set<string>();
  const activeOrdered: RealtimeRoomPlayer[] = [];
  for (const p of [...players].sort((a, b) =>
    a.isHost === b.isHost ? a.playerId.localeCompare(b.playerId) : a.isHost ? -1 : 1,
  )) {
    if (!p.playerId || seen.has(p.playerId)) continue;
    if (!p.isBot && p.status === 'offline') continue;
    seen.add(p.playerId);
    activeOrdered.push(p);
  }

  const playerOrder = activeOrdered.map((p) => p.playerId);
  const playersSnapshot: RoomPlayerSnapshot[] = activeOrdered.map((p) => ({
    playerId: p.playerId,
    name: safeName(p.name),
    avatarId: safeAvatar(p.avatarId),
    isHost: p.playerId === hostId,
    isBot: Boolean(p.isBot),
  }));

  const sessionId = generateSessionId('mafia');
  const roleAssignments = assignMafiaRolesByPlayerId(playerOrder);
  const initialState: RoomInitialState = {
    phase: 'role_reveal',
    gameMode: 'online',
    firstTurnId: playerOrder[0],
    dayNumber: 1,
  };

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const room = snap.data() as RealtimeRoomMeta;
      if (room.hostId !== hostId) return null;
      if (playersSnapshot.length < room.minPlayers) return null;
      if (!opts?.allowRestart && room.status === 'playing' && room.sessionId) {
        return { room, roleAssignments: {} };
      }

      tx.update(roomRef, {
        status: 'playing',
        gameMode: 'online',
        sessionId,
        playerOrder,
        playersSnapshot,
        initialState,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const p of playersSnapshot) {
        const assignedRole = roleAssignments[p.playerId];
        tx.set(doc(db, 'mafia_rooms', code, 'sessions', sessionId, 'roles', p.playerId), {
          playerId: p.playerId,
          sessionId,
          role: assignedRole,
          team: getMafiaTeam(assignedRole),
          assignedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'mafia_rooms', code, 'players', p.playerId), {
          alive: true,
          hasVoted: false,
          actionSubmitted: false,
          revealedRole: null,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        room: {
          ...room,
          status: 'playing',
          gameMode: 'online',
          sessionId,
          playerOrder,
          playersSnapshot,
          initialState,
        },
        roleAssignments,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Strictly private real-time listener for ONLY the current player's secret Mafia role doc. */
export function subscribeMyMafiaRole(
  code: string,
  sessionId: string,
  myPlayerId: string,
  onRole: (role: MafiaRole | null) => void,
): Unsubscribe {
  const rolePath = `mafia_rooms/${code}/sessions/${sessionId}/roles/${myPlayerId}`;
  return onSnapshot(
    doc(db, 'mafia_rooms', code, 'sessions', sessionId, 'roles', myPlayerId),
    (snap) => {
      if (!snap.exists()) {
        onRole(null);
        return;
      }
      const data = snap.data() as { role?: MafiaRole; playerId?: string; sessionId?: string };
      if (data.playerId === myPlayerId && data.sessionId === sessionId && data.role) {
        onRole(data.role);
      } else {
        onRole(null);
      }
    },
    (error) => {
      // Log/ignore transient permission during transaction commit window
      console.warn('Role listener notice:', rolePath, error.message);
    },
  );
}

/** Atomically mark a Mafia player eliminated (alive=false) and preserve their revealed role for history. */
export async function eliminateMafiaPlayerAtomic(
  code: string,
  playerId: string,
  revealedRole: MafiaRole,
): Promise<void> {
  const pRef = doc(db, 'mafia_rooms', code, 'players', playerId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) return;
      const cur = snap.data() as RealtimeRoomPlayer;
      if (cur.alive === false && cur.revealedRole === revealedRole) return;
      tx.update(pRef, {
        alive: false,
        hasVoted: false,
        actionSubmitted: false,
        revealedRole,
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal sync error; server engine remains authoritative and blocks dead player actions
  }
}

/** Atomically update a player's own public hasVoted/actionSubmitted flag while alive. */
export async function updateMyMafiaActionFlag(
  code: string,
  playerId: string,
  patch: { hasVoted?: boolean; actionSubmitted?: boolean },
): Promise<void> {
  const pRef = doc(db, 'mafia_rooms', code, 'players', playerId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) return;
      const cur = snap.data() as RealtimeRoomPlayer;
      if (cur.alive === false) return;
      tx.update(pRef, {
        ...patch,
        lastSeenMs: Date.now(),
        status: 'online',
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal best-effort mirror
  }
}

/** Host sync of public Mafia player statuses (alive/hasVoted/actionSubmitted/revealedRole on finish). */
export async function syncMafiaPublicStatuses(
  code: string,
  players: Array<{
    id: string;
    alive: boolean;
    hasVoted: boolean;
    actionSubmitted: boolean;
    revealedRole: MafiaRole | null;
  }>,
  isFinished: boolean,
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const roomRef = doc(db, 'mafia_rooms', code);
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return;
      if (isFinished) {
        tx.update(roomRef, { status: 'finished', updatedAt: serverTimestamp() });
      }
      for (const p of players) {
        const pRef = doc(db, 'mafia_rooms', code, 'players', p.id);
        const ps = await tx.get(pRef);
        if (!ps.exists()) continue;
        const cur = ps.data() as RealtimeRoomPlayer;
        const nextRole = !p.alive || isFinished ? p.revealedRole : null;
        if (
          cur.alive !== p.alive ||
          Boolean(cur.hasVoted) !== p.hasVoted ||
          Boolean(cur.actionSubmitted) !== p.actionSubmitted ||
          (cur.revealedRole ?? null) !== nextRole
        ) {
          tx.update(pRef, {
            alive: p.alive,
            hasVoted: p.hasVoted,
            actionSubmitted: p.actionSubmitted,
            revealedRole: nextRole,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch {
    // Non-fatal best-effort mirror
  }
}

/** Add a bot player atomically into a live UNO or MAFIA room (host only). */
export async function addBotToRealtimeRoom(
  gameType: GameType,
  code: string,
  hostId: string,
  currentPlayers: RealtimeRoomPlayer[],
): Promise<boolean> {
  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const pool = gameType === 'uno' ? UNO_BOT_NAMES : MAFIA_BOT_NAMES;
  const used = new Set(currentPlayers.map((p) => p.name));
  const botName = pool.find((n) => !used.has(n)) || `Bot ${currentPlayers.length + 1}`;
  const avatarId = BOT_AVATARS[currentPlayers.length % BOT_AVATARS.length];
  const randHex = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8) || String(Date.now());
  const botId = `bot_${randHex}`;
  const botRef = doc(db, colName, code, 'players', botId);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return false;
      const room = snap.data() as RealtimeRoomMeta;
      if (room.hostId !== hostId) return false;
      if (room.status !== 'lobby') return false;
      if (room.playerCount >= room.maxPlayers) return false;

      tx.set(botRef, {
        playerId: botId,
        name: safeName(botName),
        avatarId: safeAvatar(avatarId),
        isHost: false,
        isBot: true,
        ready: true,
        status: 'online',
        lastSeenMs: Date.now(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(roomRef, {
        playerCount: room.playerCount + 1,
        updatedAt: serverTimestamp(),
      });
      return true;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${colName}/${code}/players/${botId}`);
  }
}

/** Remove a bot player atomically from a live UNO or MAFIA room (host only). */
export async function removeBotFromRealtimeRoom(
  gameType: GameType,
  code: string,
  hostId: string,
  botId: string,
): Promise<boolean> {
  if (!botId.startsWith('bot_')) return false;
  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const botRef = doc(db, colName, code, 'players', botId);
  try {
    return await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const botSnap = await tx.get(botRef);
      if (!roomSnap.exists() || !botSnap.exists()) return false;
      const room = roomSnap.data() as RealtimeRoomMeta;
      if (room.hostId !== hostId) return false;
      tx.delete(botRef);
      tx.update(roomRef, {
        playerCount: Math.max(1, room.playerCount - 1),
        updatedAt: serverTimestamp(),
      });
      return true;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${code}/players/${botId}`);
  }
}

/** Leave a room cleanly, transfer host if needed, and delete room doc when empty. */
export async function leaveRealtimeRoom(
  gameType: GameType,
  code: string,
  playerId: string,
): Promise<void> {
  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const playerRef = doc(db, colName, code, 'players', playerId);

  try {
    const remainingSnap = await getDocs(query(collection(db, colName, code, 'players'), limit(12)));
    const otherHumans = remainingSnap.docs
      .map((d) => d.data() as RealtimeRoomPlayer)
      .filter((p) => p.playerId !== playerId && !p.isBot)
      .sort((a, b) => (a.status === 'online' ? -1 : 1) - (b.status === 'online' ? -1 : 1));

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const mySnap = await tx.get(playerRef);
      if (!roomSnap.exists()) return;
      const room = roomSnap.data() as RealtimeRoomMeta;

      if (!mySnap.exists()) return;

      // Pick the first candidate remaining human host that still exists inside the transaction
      let verifiedNextHost: RealtimeRoomPlayer | null = null;
      if (room.hostId === playerId && otherHumans.length > 0) {
        for (const candidate of otherHumans) {
          const candSnap = await tx.get(doc(db, colName, code, 'players', candidate.playerId));
          if (candSnap.exists()) {
            verifiedNextHost = candSnap.data() as RealtimeRoomPlayer;
            break;
          }
        }
      }

      tx.delete(playerRef);

      if (otherHumans.length === 0 || room.playerCount <= 1) {
        tx.delete(roomRef);
        return;
      }

      const nextCount = Math.max(0, room.playerCount - 1);
      if (room.hostId === playerId && verifiedNextHost) {
        tx.update(roomRef, {
          hostId: verifiedNextHost.playerId,
          hostName: verifiedNextHost.name,
          playerCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, colName, code, 'players', verifiedNextHost.playerId), {
          isHost: true,
          updatedAt: serverTimestamp(),
        });
      } else if (room.hostId === playerId && !verifiedNextHost) {
        tx.delete(roomRef);
      } else {
        tx.update(roomRef, {
          playerCount: nextCount,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch {
    // Fallback direct cleanup
    await deleteDoc(playerRef).catch(() => undefined);
  }
}

/** Remove stale disconnected players (no heartbeat > 40s) — called safely by room host. */
export async function cleanupStalePlayer(
  gameType: GameType,
  code: string,
  stalePlayerId: string,
): Promise<void> {
  const colName = colFor(gameType);
  const roomRef = doc(db, colName, code);
  const playerRef = doc(db, colName, code, 'players', stalePlayerId);
  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const pSnap = await tx.get(playerRef);
      if (!roomSnap.exists() || !pSnap.exists()) return;
      const room = roomSnap.data() as RealtimeRoomMeta;
      const p = pSnap.data() as RealtimeRoomPlayer;
      if (Date.now() - p.lastSeenMs < 40000 && p.status !== 'offline') return;
      tx.delete(playerRef);
      tx.update(roomRef, {
        playerCount: Math.max(1, room.playerCount - 1),
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal
  }
}

export function subscribePublicRooms(
  gameType: GameType,
  onRooms: (rooms: RealtimeRoomMeta[]) => void,
): Unsubscribe {
  const colName = colFor(gameType);
  const q = query(
    collection(db, colName),
    where('isPrivate', '==', false),
    where('status', '==', 'lobby'),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as RealtimeRoomMeta);
      onRooms(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, colName);
    },
  );
}

export function subscribeRealtimeRoom(
  gameType: GameType,
  code: string,
  onRoom: (room: RealtimeRoomMeta | null) => void,
  onPlayers: (players: RealtimeRoomPlayer[]) => void,
): () => void {
  const colName = colFor(gameType);
  const unsubRoom = onSnapshot(
    doc(db, colName, code),
    (snap) => {
      onRoom(snap.exists() ? (snap.data() as RealtimeRoomMeta) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `${colName}/${code}`);
    },
  );

  const unsubPlayers = onSnapshot(
    query(collection(db, colName, code, 'players'), limit(12)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as RealtimeRoomPlayer)
        .sort((a, b) => (a.isHost === b.isHost ? a.name.localeCompare(b.name) : a.isHost ? -1 : 1));
      onPlayers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `${colName}/${code}/players`);
    },
  );

  return () => {
    unsubRoom();
    unsubPlayers();
  };
}
