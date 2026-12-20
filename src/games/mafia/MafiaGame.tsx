import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Crosshair,
  Crown,
  Eye,
  HeartPulse,
  Lock,
  Moon,
  Search,
  Send,
  Shield,
  Skull,
  Sun,
  User as UserIcon,
  Users,
  Vote,
} from 'lucide-react';
import type { AppSettings, Language, PlayerIdentity } from '../../types/hub';
import type { MafiaClientState, MafiaPhase, MafiaRole } from '../../types/mafia';
import { translate } from '../../i18n/translations';
import { gameSocket } from '../../services/socketClient';
import { soundFX } from '../../services/soundEffects';
import { speakBotLine } from '../../services/botSpeech';
import { yandexGameplayStart, yandexGameplayStop } from '../../services/yandexGames';
import {
  addBotToRealtimeRoom,
  cleanupStalePlayer,
  createRealtimeRoom,
  getMafiaTeam,
  joinRealtimeRoom,
  leaveRealtimeRoom,
  removeBotFromRealtimeRoom,
  startMafiaMatchWithRoles,
  subscribeMyMafiaRole,
  subscribePublicRooms,
  subscribeRealtimeRoom,
  syncMafiaPublicStatuses,
  togglePlayerReady,
  updateMyMafiaActionFlag,
  updatePlayerPresence,
  type RealtimeRoomMeta,
  type RealtimeRoomPlayer,
} from '../../lib/realtimeRooms';
import { AvatarBadge } from '../../components/AvatarBadge';
import { VoiceChatBar } from '../../components/VoiceChatBar';
import { OnlineRoomLobby } from '../../components/OnlineRoomLobby';

import mafiaNightBgImg from '../../assets/images/mafia_night_bg_1797759625645.jpg';

const MAFIA_NIGHT_BG = mafiaNightBgImg;

interface MafiaGameProps {
  lang: Language;
  identity: PlayerIdentity;
  settings: AppSettings;
  initialMode?: 'bots' | 'rooms' | null;
  signingIn: boolean;
  onSignIn: () => void;
  onToggleBotSpeech: () => void;
  onExitHub: () => void;
  onMatchFinished: (result: {
    gameType: 'mafia';
    mode: 'bots' | 'online';
    outcome: 'win' | 'loss';
    score: number;
    playersCount: number;
    roleOrNote: string;
  }) => void;
}

function getRoleMeta(role: MafiaRole): { color: string; bg: string; icon: React.ReactNode } {
  switch (role) {
    case 'don':
      return { color: 'text-rose-300', bg: 'bg-rose-950/60 border-rose-500/40', icon: <Crown size={18} /> };
    case 'mafia':
      return { color: 'text-red-300', bg: 'bg-red-950/60 border-red-500/40', icon: <Crosshair size={18} /> };
    case 'doctor':
      return { color: 'text-emerald-300', bg: 'bg-emerald-950/60 border-emerald-500/40', icon: <HeartPulse size={18} /> };
    case 'detective':
      return { color: 'text-sky-300', bg: 'bg-sky-950/60 border-sky-500/40', icon: <Search size={18} /> };
    default:
      return { color: 'text-[#E0D6F0]', bg: 'bg-[#1F1733] border-white/15', icon: <UserIcon size={18} /> };
  }
}

export function MafiaGame({
  lang,
  identity,
  settings,
  initialMode,
  signingIn,
  onSignIn,
  onToggleBotSpeech,
  onExitHub,
  onMatchFinished,
}: MafiaGameProps) {
  const t = (key: string, params?: Record<string, string | number>) => translate(lang, key, params);

  const [state, setState] = useState<MafiaClientState | null>(null);

  // Completely separate Firebase mafia_rooms real-time lobby state
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [fbRoom, setFbRoom] = useState<RealtimeRoomMeta | null>(null);
  const [fbPlayers, setFbPlayers] = useState<RealtimeRoomPlayer[]>([]);
  const [publicRooms, setPublicRooms] = useState<RealtimeRoomMeta[]>([]);
  const [myFirestoreRole, setMyFirestoreRole] = useState<MafiaRole | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatTab, setChatTab] = useState<'public' | 'mafia'>('public');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [bgErr, setBgErr] = useState(false);

  const autoLaunchedRef = useRef(false);
  const recordedGameRef = useRef<string | null>(null);
  const lastPhaseRef = useRef<MafiaPhase | null>(null);
  const lastSpokenChatIdRef = useRef<string | null>(null);
  const syncedStartCodeRef = useRef<string | null>(null);
  const enteredSessionRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const wsCodeRef = useRef<string | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const fbRoomRef = useRef<RealtimeRoomMeta | null>(null);
  const fbPlayersRef = useRef<RealtimeRoomPlayer[]>([]);
  const hostRoleAssignmentsRef = useRef<Record<string, Record<string, MafiaRole>>>({});
  const lastSyncedStatusSigRef = useRef<string>('');
  const myRoleSubSessionRef = useRef<string>('');
  const myFirestoreRoleRef = useRef<MafiaRole | null>(null);
  const restoredRoomRef = useRef(false);

  wsCodeRef.current = state?.roomCode || null;
  activeCodeRef.current = activeRoomCode;
  fbRoomRef.current = fbRoom;
  fbPlayersRef.current = fbPlayers;
  myFirestoreRoleRef.current = myFirestoreRole;

  const mafiaStorageKey = (uid: string) => `mafia_active_room_${uid}`;

  const buildMafiaSyncPayload = (room: RealtimeRoomMeta, players: RealtimeRoomPlayer[]) => {
    const orderedRoster =
      room.playersSnapshot && room.playersSnapshot.length > 0
        ? room.playersSnapshot.map((p) => ({
            id: p.playerId,
            name: p.name,
            avatarId: p.avatarId,
            isBot: Boolean(p.isBot),
          }))
        : players
            .filter((p) => p.isBot || p.status !== 'offline')
            .sort((a, b) => (a.isHost === b.isHost ? a.playerId.localeCompare(b.playerId) : a.isHost ? -1 : 1))
            .map((p) => ({
              id: p.playerId,
              name: p.name,
              avatarId: p.avatarId,
              isBot: Boolean(p.isBot),
            }));

    const roleAssignments =
      room.sessionId && room.hostId === identity.id
        ? hostRoleAssignmentsRef.current[room.sessionId]
        : undefined;

    return {
      type: 'mafia:syncStart',
      code: room.code,
      sessionId: room.sessionId,
      hostId: room.hostId,
      isPrivate: room.isPrivate,
      maxPlayers: room.maxPlayers,
      roster: orderedRoster,
      ...(roleAssignments ? { roleAssignments } : {}),
    };
  };

  const send = (payload: Record<string, unknown>) => {
    gameSocket.send({
      ...payload,
      playerId: identity.id,
      name: identity.name,
      avatarId: identity.avatarId,
    });
  };

  useEffect(() => {
    const unsub = gameSocket.subscribe((msg) => {
      if (msg.type === 'mafia:state') {
        setState(msg.state as MafiaClientState);
        setErrorMsg(null);
      } else if (msg.type === 'mafia:left') {
        setState(null);
      } else if (msg.type === 'mafia:error') {
        const code = String(msg.error || '');
        if (code === 'ROOM_NOT_FOUND') setErrorMsg(t('common.errNotFound'));
        else if (code === 'ROOM_FULL') setErrorMsg(t('common.errFull'));
        else if (code === 'GAME_ALREADY_STARTED') setErrorMsg(t('common.errStarted'));
        else if (code === 'PLAYER_ELIMINATED') setErrorMsg(t('mafia.eliminated'));
        else if (code === 'ALREADY_ACTED') setErrorMsg(t('mafia.actionConfirmed'));
        else if (code === 'ALREADY_VOTED') setErrorMsg(t('mafia.voteLocked'));
        else setErrorMsg(t('common.errGeneric'));
      }
    });

    const unsubReconnect = gameSocket.onReconnect(() => {
      const activeRoom = fbRoomRef.current;
      if (activeRoom && activeRoom.status === 'playing') {
        send(buildMafiaSyncPayload(activeRoom, fbPlayersRef.current));
      } else if (wsCodeRef.current) {
        send({ type: 'mafia:attach', code: wsCodeRef.current });
      }
    });

    return () => {
      unsub();
      unsubReconnect();
      yandexGameplayStop();
    };
  }, [identity.id, identity.name, identity.avatarId]);

  useEffect(() => {
    if (identity.isGuest || activeRoomCode || state) {
      setPublicRooms([]);
      return;
    }
    const unsub = subscribePublicRooms('mafia', (rooms) => setPublicRooms(rooms));
    return unsub;
  }, [identity.isGuest, activeRoomCode, state]);

  useEffect(() => {
    if (!activeRoomCode || identity.isGuest) return;
    const code = activeRoomCode;

    const unsub = subscribeRealtimeRoom(
      'mafia',
      code,
      (room) => {
        setFbRoom(room);
        if (!room) {
          try {
            sessionStorage.removeItem(mafiaStorageKey(identity.id));
          } catch {
            // ignore storage errors
          }
          setActiveRoomCode(null);
          setFbPlayers([]);
          setMyFirestoreRole(null);
          setState(null);
          syncedStartCodeRef.current = null;
          enteredSessionRef.current = null;
          hostRoleAssignmentsRef.current = {};
          lastSyncedStatusSigRef.current = '';
          myRoleSubSessionRef.current = '';
        }
      },
      (players) => setFbPlayers(players),
    );

    const heartbeat = setInterval(() => {
      updatePlayerPresence('mafia', code, identity.id, document.visibilityState === 'hidden' ? 'away' : 'online');
    }, 10000);

    const onVisibility = () => {
      updatePlayerPresence('mafia', code, identity.id, document.visibilityState === 'hidden' ? 'away' : 'online');
    };
    const onUnload = () => updatePlayerPresence('mafia', code, identity.id, 'offline');

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
      unsub();
    };
  }, [activeRoomCode, identity.id, identity.isGuest]);

  // Restore active online Mafia room after a page refresh using the authenticated player's original identity
  useEffect(() => {
    if (identity.isGuest || activeRoomCode || restoredRoomRef.current) return;
    restoredRoomRef.current = true;
    try {
      const saved = sessionStorage.getItem(mafiaStorageKey(identity.id));
      if (saved && /^[A-Z0-9]{6}$/.test(saved)) {
        setActiveRoomCode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [identity.id, identity.isGuest, activeRoomCode]);

  // Persist active online Mafia room code for refresh recovery
  useEffect(() => {
    if (identity.isGuest) return;
    try {
      if (activeRoomCode) sessionStorage.setItem(mafiaStorageKey(identity.id), activeRoomCode);
      else sessionStorage.removeItem(mafiaStorageKey(identity.id));
    } catch {
      // ignore storage errors
    }
  }, [activeRoomCode, identity.id, identity.isGuest]);

  // Strictly private real-time listener for ONLY this player's immutable Mafia role document
  useEffect(() => {
    if (!activeRoomCode || !fbRoom?.sessionId || identity.isGuest) {
      setMyFirestoreRole(null);
      myRoleSubSessionRef.current = '';
      return;
    }
    const subKey = `${activeRoomCode}:${fbRoom.sessionId}:${identity.id}`;
    if (myRoleSubSessionRef.current !== subKey) {
      myRoleSubSessionRef.current = subKey;
      setMyFirestoreRole(null);
    }
    return subscribeMyMafiaRole(activeRoomCode, fbRoom.sessionId, identity.id, (role) => {
      if (role) setMyFirestoreRole(role);
    });
  }, [activeRoomCode, fbRoom?.sessionId, identity.id, identity.isGuest]);

  // Host mirrors authoritative public player status (alive/hasVoted/actionSubmitted/revealedRole) to Firestore atomically
  useEffect(() => {
    if (!state || !activeRoomCode || !fbRoom || identity.isGuest) return;
    if (fbRoom.hostId !== identity.id) return;
    if (state.roomCode !== fbRoom.code) return;
    if (fbRoom.sessionId && state.sessionId && state.sessionId !== fbRoom.sessionId) return;

    const isFinished = state.phase === 'finished';
    const sig = `${state.sessionId || ''}|${state.phase}|${state.players
      .map((p) => `${p.id}:${p.alive ? 1 : 0}:${p.hasVoted ? 1 : 0}:${p.actionSubmitted ? 1 : 0}:${p.revealedRole || ''}`)
      .join(',')}`;
    if (lastSyncedStatusSigRef.current === sig) return;
    lastSyncedStatusSigRef.current = sig;

    syncMafiaPublicStatuses(
      fbRoom.code,
      state.players.map((p) => ({
        id: p.id,
        alive: p.alive,
        hasVoted: p.hasVoted,
        actionSubmitted: p.actionSubmitted,
        revealedRole: p.revealedRole,
      })),
      isFinished,
    );
  }, [state, activeRoomCode, fbRoom?.code, fbRoom?.hostId, fbRoom?.sessionId, identity.id, identity.isGuest]);

  // When Firebase room transitions to 'playing', BOTH host and guest immediately sync the SAME sessionId
  useEffect(() => {
    if (!fbRoom || fbRoom.status !== 'playing') return;
    const sessionKey = `${fbRoom.code}:${fbRoom.sessionId || 'playing'}`;

    if (
      state &&
      state.roomCode === fbRoom.code &&
      state.phase !== 'lobby' &&
      (!fbRoom.sessionId || state.sessionId === fbRoom.sessionId)
    ) {
      enteredSessionRef.current = sessionKey;
      syncedStartCodeRef.current = sessionKey;
      return;
    }

    const payload = buildMafiaSyncPayload(fbRoom, fbPlayers);
    if (payload.roster.length < fbRoom.minPlayers) return;

    if (syncedStartCodeRef.current !== sessionKey) {
      syncedStartCodeRef.current = sessionKey;
      enteredSessionRef.current = sessionKey;
      send(payload);
    }

    const retry = setInterval(() => {
      const latestRoom = fbRoomRef.current;
      if (!latestRoom || latestRoom.status !== 'playing') return;
      send(buildMafiaSyncPayload(latestRoom, fbPlayersRef.current));
    }, 2000);

    return () => clearInterval(retry);
  }, [
    fbRoom?.status,
    fbRoom?.code,
    fbRoom?.hostId,
    fbRoom?.sessionId,
    fbRoom?.playersSnapshot,
    fbPlayers.length,
    state?.roomCode,
    state?.sessionId,
    state?.phase,
  ]);

  useEffect(() => {
    if (initialMode === 'bots' && !autoLaunchedRef.current && !state && !activeRoomCode) {
      autoLaunchedRef.current = true;
      soundFX.click();
      send({ type: 'mafia:create', isPrivate: true, botCount: 5, autoStart: true });
    }
  }, [initialMode]);

  useEffect(() => {
    if (!state || !state.phaseEndsAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [state?.phaseEndsAt]);

  useEffect(() => {
    if (!state) return;

    if (lastPhaseRef.current !== state.phase) {
      const prev = lastPhaseRef.current;
      lastPhaseRef.current = state.phase;

      if (state.phase === 'night') {
        soundFX.nightFall();
        if (state.myTeam === 'mafia') setChatTab('mafia');
      } else if (state.phase === 'morning') {
        soundFX.morningDawn();
        setChatTab('public');
      } else if (state.phase === 'day_discussion') {
        setChatTab('public');
      } else if (state.phase === 'elimination') {
        if (state.lastReport?.eliminatedPlayerId) soundFX.eliminate();
      } else if (state.phase === 'role_reveal') {
        yandexGameplayStart();
      } else if (state.phase === 'finished') {
        yandexGameplayStop();
        const myRole = myFirestoreRoleRef.current || state.myRole;
        const myTeam = myRole ? getMafiaTeam(myRole) : state.myTeam;
        const key = `${state.roomCode}_${state.sessionId || ''}_${state.players.length}_${state.winnerTeam}`;
        if (prev !== 'finished' && recordedGameRef.current !== key && myTeam && myRole) {
          recordedGameRef.current = key;
          const won = state.winnerTeam === myTeam;
          if (won) soundFX.win();
          const hasOtherHuman = state.players.some((p) => !p.isBot && p.id !== state.myId);
          onMatchFinished({
            gameType: 'mafia',
            mode: hasOtherHuman ? 'online' : 'bots',
            outcome: won ? 'win' : 'loss',
            score: won ? 120 : 25,
            playersCount: state.players.length,
            roleOrNote: t(`mafia.role.${myRole}`),
          });
        }
      }
    }

    const latestMsg = state.chat[state.chat.length - 1];
    if (latestMsg && latestMsg.id !== lastSpokenChatIdRef.current) {
      lastSpokenChatIdRef.current = latestMsg.id;
      const isBotMsg = latestMsg.channel !== 'system' && latestMsg.senderId !== state.myId && Boolean(latestMsg.key);
      if (isBotMsg && latestMsg.key) {
        speakBotLine(t(latestMsg.key, latestMsg.params), lang, latestMsg.senderName);
      }
    }

    if (settings.autoScrollChat) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [state]);

  const mapJoinError = (code: string) => {
    if (code === 'ROOM_NOT_FOUND') return t('common.errNotFound');
    if (code === 'ROOM_FULL') return t('common.errFull');
    if (code === 'GAME_ALREADY_STARTED') return t('common.errStarted');
    if (code === 'DUPLICATE_PLAYER') return t('room.errDuplicate');
    return t('common.errGeneric');
  };

  const handleCreateOnlineRoom = async (isPrivate: boolean) => {
    if (identity.isGuest) {
      setErrorMsg(t('room.signInRequired'));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    soundFX.click();
    try {
      const room = await createRealtimeRoom('mafia', identity, { isPrivate, maxPlayers: 8 });
      syncedStartCodeRef.current = null;
      setFbRoom(room);
      setActiveRoomCode(room.code);
    } catch {
      setErrorMsg(t('common.errGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinOnlineRoom = async (rawCode: string) => {
    if (identity.isGuest) {
      setErrorMsg(t('room.signInRequired'));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    soundFX.click();
    try {
      const res = await joinRealtimeRoom('mafia', rawCode, identity);
      if (!res.ok) {
        setErrorMsg(mapJoinError(res.error));
        return;
      }
      syncedStartCodeRef.current = null;
      setFbRoom(res.room);
      setActiveRoomCode(res.room.code);
    } catch {
      setErrorMsg(t('common.errGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveOnlineRoom = async () => {
    const code = activeRoomCode;
    try {
      sessionStorage.removeItem(mafiaStorageKey(identity.id));
    } catch {
      // ignore storage errors
    }
    setActiveRoomCode(null);
    setFbRoom(null);
    setFbPlayers([]);
    setMyFirestoreRole(null);
    syncedStartCodeRef.current = null;
    enteredSessionRef.current = null;
    hostRoleAssignmentsRef.current = {};
    lastSyncedStatusSigRef.current = '';
    myRoleSubSessionRef.current = '';
    if (state) send({ type: 'mafia:leave' });
    setState(null);
    if (code && !identity.isGuest) {
      await leaveRealtimeRoom('mafia', code, identity.id);
    }
  };

  const handleStartOnlineMatch = async (allowRestart = false) => {
    if (!fbRoom || fbRoom.hostId !== identity.id) return;
    const sourcePlayers =
      allowRestart && fbPlayers.filter((p) => p.isBot || p.status !== 'offline').length < fbRoom.minPlayers
        ? (fbRoom.playersSnapshot || []).map((p) => ({
            playerId: p.playerId,
            name: p.name,
            avatarId: p.avatarId,
            isHost: p.isHost,
            isBot: Boolean(p.isBot),
            ready: true,
            status: 'online' as const,
            lastSeenMs: Date.now(),
          }))
        : fbPlayers;
    const activeCount = sourcePlayers.filter((p) => p.isBot || p.status !== 'offline').length;
    if (activeCount < fbRoom.minPlayers) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await startMafiaMatchWithRoles(fbRoom.code, identity.id, sourcePlayers, {
        allowRestart,
      });
      if (res) {
        if (res.room.sessionId && Object.keys(res.roleAssignments).length > 0) {
          hostRoleAssignmentsRef.current[res.room.sessionId] = res.roleAssignments;
        }
        syncedStartCodeRef.current = null;
        lastSyncedStatusSigRef.current = '';
        setFbRoom(res.room);
      }
    } catch {
      setErrorMsg(t('common.errGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    send({ type: 'mafia:chat', text: chatText.trim(), channel: chatTab });
    setChatText('');
  };

  // --- REAL-TIME FIREBASE MULTIPLAYER LOBBY (ONLY while status === 'lobby') ---
  if (activeRoomCode && fbRoom && fbRoom.status === 'lobby') {
    return (
      <OnlineRoomLobby
        title={t('mafia.title')}
        lang={lang}
        room={fbRoom}
        players={fbPlayers}
        myId={identity.id}
        accentClass="border-violet-400/35"
        startButtonClass="bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B]"
        onToggleReady={(ready) => togglePlayerReady('mafia', fbRoom.code, identity.id, ready)}
        onLeave={handleLeaveOnlineRoom}
        onStart={() => handleStartOnlineMatch(false)}
        onCleanupOffline={(pid) => cleanupStalePlayer('mafia', fbRoom.code, pid)}
        onAddBot={() => addBotToRealtimeRoom('mafia', fbRoom.code, identity.id, fbPlayers)}
        onRemoveBot={(botId) => removeBotFromRealtimeRoom('mafia', fbRoom.code, identity.id, botId)}
        extraInfo={
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#CFC7DC] border-y border-white/[0.08] py-3">
            {(['don', 'mafia', 'doctor', 'detective', 'citizen'] as MafiaRole[]).map((role) => (
              <span key={role} className={`inline-flex items-center gap-1.5 ${getRoleMeta(role).color}`}>
                {getRoleMeta(role).icon}
                <span>{t(`mafia.role.${role}`)}</span>
              </span>
            ))}
          </div>
        }
      />
    );
  }

  // --- IMMEDIATE SYNCHRONIZED MATCH ENTRY (BOTH host & guest leave the waiting room as soon as status === 'playing') ---
  if (
    activeRoomCode &&
    fbRoom &&
    fbRoom.status === 'playing' &&
    (!state || state.roomCode !== fbRoom.code || state.phase === 'lobby' || (fbRoom.sessionId && state.sessionId !== fbRoom.sessionId))
  ) {
    const ordered =
      fbRoom.playersSnapshot && fbRoom.playersSnapshot.length > 0
        ? fbRoom.playersSnapshot
        : fbPlayers.map((p) => ({
            playerId: p.playerId,
            name: p.name,
            avatarId: p.avatarId,
            isHost: p.isHost,
          }));
    return (
      <main className="min-h-[calc(100vh-4rem)] flex flex-col items-center justify-center px-4 py-12 bg-gradient-to-b from-[#0C081B] via-[#120A24] to-[#07050E]">
        <div className="w-full max-w-lg rounded-2xl bg-[#150E22]/90 border border-[#D4AF37]/40 p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full border-2 border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin" />
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-[#F4F0FA]">{t('mafia.title')}</h1>
            <p className="text-xs text-[#C9BFE0] font-mono tracking-wider">
              {fbRoom.code} · {fbRoom.gameMode || 'online'}
              {fbRoom.sessionId ? ` · ${fbRoom.sessionId.slice(-6)}` : ''}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
            {ordered.map((p, idx) => (
              <div
                key={p.playerId}
                className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/35 border border-white/10"
              >
                <span className="font-mono text-xs text-[#F2CE5B] tabular-nums">#{idx + 1}</span>
                <AvatarBadge avatarId={p.avatarId} size="sm" />
                <span className="text-sm text-[#F4F0FA] truncate">
                  {p.name}
                  {p.playerId === identity.id ? ` (${t('common.you')})` : ''}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleLeaveOnlineRoom}
            className="h-10 px-5 rounded-xl bg-[#24193A] hover:bg-[#312250] border border-white/15 text-xs font-medium text-[#F4F0FA] cursor-pointer"
          >
            {t('common.leaveRoom')}
          </button>
        </div>
      </main>
    );
  }

  // --- ENTRY / ROOM BROWSER VIEW ---
  if (!state) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-24 md:pb-16 space-y-8">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onExitHub}
            className="inline-flex items-center gap-1.5 text-sm text-[#BDB3CE] hover:text-[#F2CE5B] transition-colors cursor-pointer mb-1"
          >
            <ArrowLeft size={16} />
            <span>{t('common.backHome')}</span>
          </button>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F0FA]">
            {t('mafia.title')}
          </h1>
          <p className="text-sm sm:text-base text-[#BFB5D1] max-w-2xl">
            {t('mafia.subtitle')}
          </p>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2.5 p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-sm">
            <AlertCircle size={18} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {identity.isGuest && (
          <div className="p-4 rounded-2xl bg-[#191229] border border-[#D4AF37]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-[#DED7EB]">{t('room.signInRequired')}</p>
            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="h-10 px-5 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('auth.signInGoogle')}
            </button>
          </div>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => {
              soundFX.click();
              send({ type: 'mafia:create', isPrivate: true, botCount: 5, autoStart: true });
            }}
            className="p-6 rounded-2xl bg-gradient-to-br from-[#2B174D] via-[#1C1033] to-[#110B1F] border border-violet-400/35 text-left space-y-2 hover:border-[#D4AF37]/60 transition-all cursor-pointer"
          >
            <span className="font-display text-xl font-bold text-[#F2CE5B] block">
              {t('common.quickBots')}
            </span>
            <span className="text-sm text-[#CFC5E2] block">{t('home.mafiaTag')}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateOnlineRoom(true)}
            className="p-6 rounded-2xl bg-[#160F24] hover:bg-[#1F1533] border border-white/15 text-left space-y-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="font-display text-xl font-bold text-[#F4F0FA] inline-flex items-center gap-2">
              <Lock size={18} className="text-[#F2CE5B]" />
              {t('common.createPrivate')}
            </span>
            <span className="text-sm text-[#BFB5D1] block">
              {t('common.roomCode')} · 4–10 {t('common.players')}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateOnlineRoom(false)}
            className="p-6 rounded-2xl bg-[#160F24] hover:bg-[#1F1533] border border-white/15 text-left space-y-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="font-display text-xl font-bold text-[#F4F0FA] inline-flex items-center gap-2">
              <Users size={18} className="text-violet-300" />
              {t('common.createPublic')}
            </span>
            <span className="text-sm text-[#BFB5D1] block">{t('common.openRooms')}</span>
          </button>
        </section>

        <section className="bg-[#150E22] border border-white/10 rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#F4F0FA]">
            {t('common.roomCode')}
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinOnlineRoom(joinCode);
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              maxLength={6}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder={t('common.enterCode')}
              className="flex-1 h-12 px-4 rounded-xl bg-[#0D0916] border border-white/15 font-mono uppercase tracking-[0.2em] text-base text-[#F4F0FA] placeholder:tracking-normal placeholder:font-sans placeholder-[#7B6F92] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-12 px-6 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {t('common.join')}
            </button>
          </form>
        </section>

        <section className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#F4F0FA]">
            {t('common.openRooms')}
          </h2>
          {publicRooms.length === 0 ? (
            <p className="text-sm text-[#9F93B5]">{t('common.noPublicRooms')}</p>
          ) : (
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {publicRooms.map((r) => {
                const isFull = r.playerCount >= r.maxPlayers;
                return (
                  <div key={r.code} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 text-sm">
                      <span className="font-mono font-semibold text-[#F2CE5B] tracking-widest">{r.code}</span>
                      <span className="text-[#786D8E]">·</span>
                      <span className="text-[#F4F0FA]">{r.hostName}</span>
                      <span className="text-[#786D8E]">·</span>
                      <span className="text-[#BDB3CE] tabular-nums">{r.playerCount}/{r.maxPlayers}</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy || isFull}
                      onClick={() => handleJoinOnlineRoom(r.code)}
                      className="px-4 py-2 rounded-lg bg-[#24193A] hover:bg-[#312250] border border-white/15 text-sm font-medium text-[#F4F0FA] cursor-pointer disabled:opacity-40"
                    >
                      {t('common.join')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="border-t border-white/[0.08] pt-6 space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-[#F4F0FA]">
              {t('mafia.rulesHeading')}
            </h3>
            <p className="text-sm text-[#B7ACCB]">{t('mafia.rulesBody')}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {(['don', 'mafia', 'doctor', 'detective', 'citizen'] as MafiaRole[]).map((role) => {
              const rm = getRoleMeta(role);
              return (
                <div key={role} className={`p-4 rounded-xl border ${rm.bg} space-y-1.5`}>
                  <div className={`flex items-center gap-2 font-display font-semibold ${rm.color}`}>
                    {rm.icon}
                    <span>{t(`mafia.role.${role}`)}</span>
                  </div>
                  <p className="text-xs text-[#CFC7DC] leading-relaxed">
                    {t(`mafia.roleDesc.${role}`)}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    );
  }

  // --- ACTIVE NOIR MAFIA PARLOR ---
  const isHost = state.hostId === state.myId;
  const me = state.players.find((p) => p.id === state.myId);
  const fbMe = activeRoomCode ? fbPlayers.find((p) => p.playerId === identity.id) : undefined;
  const amIAlive = Boolean(me?.alive && fbMe?.alive !== false);
  const effectiveMyRole: MafiaRole | null = myFirestoreRole || state.myRole;
  const effectiveMyTeam = effectiveMyRole ? getMafiaTeam(effectiveMyRole) : state.myTeam;
  const myRoleMeta = effectiveMyRole ? getRoleMeta(effectiveMyRole) : null;
  const isNight = state.phase === 'night';
  const isDayPhase = state.phase === 'morning' || state.phase === 'day_discussion' || state.phase === 'day_voting' || state.phase === 'elimination';
  const hasSubmittedNight = Boolean(state.myNightTargetId || me?.actionSubmitted);
  const hasSubmittedVote = Boolean(state.myVoteTargetId || me?.hasVoted);
  const canActNight = Boolean(isNight && amIAlive && effectiveMyRole && effectiveMyRole !== 'citizen');
  const canVote = Boolean(state.phase === 'day_voting' && amIAlive);
  const phaseLabel = t(`mafia.phase.${state.phase}`, { day: state.dayNumber });
  const visibleMessages = state.chat.filter((m) =>
    chatTab === 'mafia' ? m.channel === 'mafia' : m.channel !== 'mafia',
  );
  const canSendChat =
    chatTab === 'mafia'
      ? Boolean(isNight && amIAlive && effectiveMyTeam === 'mafia')
      : Boolean(amIAlive && (state.phase === 'day_discussion' || state.phase === 'day_voting' || state.phase === 'morning'));

  const canTargetForNight = (targetId: string, targetAlive: boolean, targetRole: MafiaRole | null) => {
    if (!canActNight || hasSubmittedNight || !targetAlive || !effectiveMyRole) return false;
    if (effectiveMyRole === 'mafia' || effectiveMyRole === 'don') return targetRole !== 'mafia' && targetRole !== 'don';
    if (effectiveMyRole === 'doctor') return targetId !== state.lastDoctorSavedId;
    if (effectiveMyRole === 'detective') return targetId !== state.myId;
    return false;
  };

  return (
    <main className="relative min-h-[calc(100vh-4rem)] pb-24 md:pb-10 overflow-hidden">
      {!bgErr && (
        <img
          src={MAFIA_NIGHT_BG}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBgErr(true)}
          className="fixed inset-0 w-full h-full object-cover pointer-events-none opacity-40"
        />
      )}
      <div
        className={`fixed inset-0 pointer-events-none transition-colors duration-700 ${
          isDayPhase
            ? 'bg-gradient-to-b from-[#2A1C19]/80 via-[#150E22]/86 to-[#0B0812]/96'
            : 'bg-gradient-to-b from-[#0C081B]/82 via-[#120A24]/90 to-[#07050E]/97'
        }`}
      />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-black/45 backdrop-blur-md border border-white/10 rounded-2xl px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleLeaveOnlineRoom}
              className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs sm:text-sm text-[#F4F0FA] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span className="hidden sm:inline">{t('common.leaveRoom')}</span>
            </button>
            <div className="flex items-center gap-2">
              {isDayPhase ? <Sun size={18} className="text-amber-300" /> : <Moon size={18} className="text-violet-300" />}
              <h1 className="font-display text-lg sm:text-xl font-bold text-[#F4F0FA]">{phaseLabel}</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {secondsLeft > 0 && (
              <span className="font-mono text-base font-bold text-[#F2CE5B] tabular-nums">{secondsLeft}s</span>
            )}
            {isHost &&
              (state.phase === 'role_reveal' ||
                state.phase === 'morning' ||
                state.phase === 'day_discussion' ||
                state.phase === 'elimination') && (
                <button
                  type="button"
                  onClick={() => send({ type: 'mafia:advance' })}
                  className="h-9 px-3.5 rounded-lg bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-xs cursor-pointer whitespace-nowrap"
                >
                  {t('mafia.nextPhase')}
                </button>
              )}
            <span className="font-mono text-xs text-[#A99EBE] tracking-widest hidden sm:inline">{state.roomCode}</span>
          </div>
        </div>

        <VoiceChatBar
          channelId={isNight && effectiveMyTeam === 'mafia' ? `mafia:${state.roomCode}:night` : `mafia:${state.roomCode}`}
          identity={identity}
          lang={lang}
          botSpeechEnabled={settings.botSpeechEnabled}
          onToggleBotSpeech={onToggleBotSpeech}
          talkLocked={Boolean(isNight && effectiveMyTeam !== 'mafia')}
          lockLabel={t('voice.nightMuted')}
        />

        {effectiveMyRole && myRoleMeta && (
          <div className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${myRoleMeta.bg}`}>
            <div className="flex items-center gap-3.5">
              <div className={`w-11 h-11 rounded-xl bg-black/35 flex items-center justify-center ${myRoleMeta.color}`}>
                {myRoleMeta.icon}
              </div>
              <div>
                <p className="text-xs text-[#CFC7DC]">{t('mafia.yourRole')}</p>
                <p className={`font-display text-xl font-bold ${myRoleMeta.color}`}>
                  {t(`mafia.role.${effectiveMyRole}`)}
                  <span className="text-xs font-sans font-normal text-[#CFC7DC] ml-2">
                    · {t(`mafia.team.${effectiveMyTeam}`)}
                  </span>
                </p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-[#DED7EB] max-w-md">{t(`mafia.roleDesc.${effectiveMyRole}`)}</p>
          </div>
        )}

        {state.lastReport && (state.phase === 'morning' || state.phase === 'elimination') && (
          <div className="p-5 rounded-2xl bg-[#1C142B]/95 border border-[#D4AF37]/45 text-center space-y-1 animate-fade-in-up">
            {state.phase === 'morning' && (
              <p className="font-display text-lg sm:text-xl font-semibold text-[#F4F0FA]">
                {state.lastReport.killedPlayerName
                  ? t('mafia.reportKilled', {
                      name: state.lastReport.killedPlayerName,
                      role: state.lastReport.killedRole ? t(`mafia.role.${state.lastReport.killedRole}`) : '',
                    })
                  : state.lastReport.savedByDoctor
                    ? t('mafia.reportSaved')
                    : t('mafia.reportCalm')}
              </p>
            )}
            {state.phase === 'elimination' && (
              <p className="font-display text-lg sm:text-xl font-semibold text-[#F4F0FA]">
                {state.lastReport.eliminatedPlayerName
                  ? t('mafia.reportEliminated', {
                      name: state.lastReport.eliminatedPlayerName,
                      role: state.lastReport.eliminatedRole ? t(`mafia.role.${state.lastReport.eliminatedRole}`) : '',
                    })
                  : state.lastReport.wasTie
                    ? t('mafia.reportTie')
                    : t('mafia.reportSkipped')}
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#D1C8E0]">
              <span>
                {!amIAlive && state.phase !== 'finished'
                  ? t('mafia.eliminated')
                  : isNight
                    ? canActNight
                      ? hasSubmittedNight
                        ? t('mafia.actionConfirmed')
                        : t('mafia.selectTargetNight')
                      : t('mafia.sleeping')
                    : state.phase === 'day_voting'
                      ? hasSubmittedVote
                        ? t('mafia.voteLocked')
                        : t('mafia.voteAction')
                      : `${t('common.players')}: ${state.players.filter((p) => p.alive).length}`}
              </span>
              {canVote && (
                <button
                  type="button"
                  disabled={hasSubmittedVote}
                  onClick={() => {
                    if (!amIAlive || hasSubmittedVote) return;
                    soundFX.voteTick();
                    if (activeRoomCode && fbRoom && !identity.isGuest) {
                      updateMyMafiaActionFlag(fbRoom.code, identity.id, { hasVoted: true });
                    }
                    send({ type: 'mafia:vote', targetId: 'skip' });
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    state.myVoteTargetId === 'skip'
                      ? 'bg-[#D4AF37] border-[#D4AF37] text-[#110B1B]'
                      : 'bg-white/10 border-white/20 text-[#F4F0FA] hover:bg-white/15'
                  }`}
                >
                  {t('mafia.skipVote')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {state.players.map((p) => {
                const isSelf = p.id === state.myId;
                const nightSelectable = canTargetForNight(p.id, p.alive, p.revealedRole);
                const voteSelectable = canVote && p.alive && !isSelf && !hasSubmittedVote;
                const isNightSelected = state.myNightTargetId === p.id;
                const isVoteSelected = state.myVoteTargetId === p.id;
                const teamProposalCount = Object.values(state.mafiaNightProposals).filter((id) => id === p.id).length;

                return (
                  <div
                    key={p.id}
                    className={`p-4 rounded-2xl border backdrop-blur-sm transition-all flex flex-col justify-between gap-3 ${
                      !p.alive
                        ? 'bg-black/50 border-white/[0.06] opacity-60'
                        : isNightSelected || isVoteSelected
                          ? 'bg-[#2A1B47]/90 border-[#F2CE5B]'
                          : 'bg-[#150E22]/85 border-white/12'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs text-[#9F93B5] tabular-nums">#{p.seat}</span>
                        <AvatarBadge avatarId={p.avatarId} size="md" className={!p.alive ? 'grayscale' : ''} />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#F4F0FA] truncate">
                            {p.name}
                            {isSelf ? ` (${t('common.you')})` : ''}
                          </p>
                          <p className="text-xs flex flex-wrap items-center gap-1.5 mt-0.5">
                            {p.alive ? (
                              <span className="text-emerald-300">{t('mafia.alive')}</span>
                            ) : (
                              <span className="text-rose-300 inline-flex items-center gap-1">
                                <Skull size={12} />
                                {t('mafia.eliminated')}
                              </span>
                            )}
                            {!p.isBot && !p.connected && (
                              <span className="text-amber-300/80">· offline</span>
                            )}
                            {state.phase === 'day_voting' && p.alive && p.hasVoted && (
                              <span className="text-[#F2CE5B]">· {t('mafia.voteLocked')}</span>
                            )}
                            {isNight && isSelf && p.alive && p.actionSubmitted && (
                              <span className="text-[#F2CE5B]">· {t('mafia.actionConfirmed')}</span>
                            )}
                            {p.revealedRole && (
                              <span className={`font-medium ${getRoleMeta(p.revealedRole).color}`}>
                                · {t(`mafia.role.${p.revealedRole}`)}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      {state.phase === 'day_voting' && p.votesReceived > 0 && (
                        <span className="font-mono text-xs font-bold px-2 py-1 rounded-md bg-amber-500/20 text-amber-200 tabular-nums shrink-0">
                          {p.votesReceived}
                        </span>
                      )}
                      {isNight && teamProposalCount > 0 && effectiveMyTeam === 'mafia' && (
                        <span className="font-mono text-xs font-bold px-2 py-1 rounded-md bg-rose-500/25 text-rose-200 tabular-nums shrink-0">
                          <Crosshair size={12} className="inline mr-1" />
                          {teamProposalCount}
                        </span>
                      )}
                    </div>

                    {nightSelectable && (
                      <button
                        type="button"
                        disabled={!amIAlive || hasSubmittedNight}
                        onClick={() => {
                          if (!amIAlive || hasSubmittedNight) return;
                          soundFX.click();
                          if (activeRoomCode && fbRoom && !identity.isGuest) {
                            updateMyMafiaActionFlag(fbRoom.code, identity.id, { actionSubmitted: true });
                          }
                          send({ type: 'mafia:nightAction', targetId: p.id });
                        }}
                        className={`w-full h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isNightSelected
                            ? 'bg-[#D4AF37] text-[#110B1B]'
                            : 'bg-white/10 hover:bg-[#D4AF37]/25 border border-white/15 text-[#F4F0FA]'
                        }`}
                      >
                        {effectiveMyRole === 'doctor' ? <Shield size={14} /> : effectiveMyRole === 'detective' ? <Eye size={14} /> : <Crosshair size={14} />}
                        <span>{isNightSelected ? t('mafia.actionConfirmed') : t('mafia.selectTargetNight')}</span>
                      </button>
                    )}

                    {voteSelectable && (
                      <button
                        type="button"
                        disabled={!amIAlive || hasSubmittedVote}
                        onClick={() => {
                          if (!amIAlive || hasSubmittedVote) return;
                          soundFX.voteTick();
                          if (activeRoomCode && fbRoom && !identity.isGuest) {
                            updateMyMafiaActionFlag(fbRoom.code, identity.id, { hasVoted: true });
                          }
                          send({ type: 'mafia:vote', targetId: p.id });
                        }}
                        className={`w-full h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isVoteSelected
                            ? 'bg-[#D4AF37] text-[#110B1B]'
                            : 'bg-white/10 hover:bg-rose-500/25 border border-white/15 text-[#F4F0FA]'
                        }`}
                      >
                        <Vote size={14} />
                        <span>{isVoteSelected ? t('mafia.voteLocked') : t('mafia.voteAction')}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <aside className="lg:col-span-4 space-y-4">
            {effectiveMyRole === 'detective' && (
              <div className="bg-[#0F1B2C]/90 border border-sky-500/35 rounded-2xl p-4 space-y-2.5">
                <h2 className="font-display text-sm font-semibold text-sky-300 flex items-center gap-2">
                  <Search size={15} />
                  <span>{t('mafia.notebook')}</span>
                </h2>
                {state.inspections.length === 0 ? (
                  <p className="text-xs text-sky-100/70">{t('mafia.roleDesc.detective')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {state.inspections.map((rec, i) => (
                      <div key={i} className="text-xs flex items-center justify-between gap-2 py-1 border-b border-white/10 last:border-b-0">
                        <span className="text-[#F4F0FA]">
                          N{rec.nightNumber} · {rec.targetName}
                        </span>
                        <span className={rec.isMafia ? 'font-bold text-rose-400' : 'font-bold text-emerald-400'}>
                          {rec.isMafia ? t('mafia.foundMafia') : t('mafia.foundTown')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="bg-[#120C1F]/90 border border-white/12 rounded-2xl flex flex-col h-[390px] overflow-hidden backdrop-blur-md">
              <div className="flex items-center border-b border-white/10 p-1.5 gap-1">
                <button
                  type="button"
                  onClick={() => setChatTab('public')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    chatTab === 'public' ? 'bg-[#261B3E] text-[#F2CE5B]' : 'text-[#A99EBE] hover:text-[#F4F0FA]'
                  }`}
                >
                  {t('mafia.publicChat')}
                </button>
                {(effectiveMyTeam === 'mafia' || state.phase === 'finished') && (
                  <button
                    type="button"
                    onClick={() => setChatTab('mafia')}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      chatTab === 'mafia' ? 'bg-rose-950/90 text-rose-300' : 'text-[#A99EBE] hover:text-rose-200'
                    }`}
                  >
                    {t('mafia.mafiaChat')}
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto hub-scroll p-3.5 space-y-2.5">
                {visibleMessages.map((m) => (
                  <div key={m.id} className="text-xs leading-relaxed">
                    {m.channel === 'system' ? (
                      <p className="text-[#F2CE5B]/90 italic">{m.key ? t(m.key, m.params) : m.text}</p>
                    ) : (
                      <p className="text-[#E6E0F0]">
                        <span className={`font-semibold mr-1.5 ${m.channel === 'mafia' ? 'text-rose-300' : 'text-[#C4B5FD]'}`}>
                          {m.senderName}:
                        </span>
                        <span>{m.key ? t(m.key, m.params) : m.text}</span>
                      </p>
                    )}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={handleSendChat} className="p-2.5 border-t border-white/10 flex gap-2">
                <input
                  type="text"
                  maxLength={220}
                  value={chatText}
                  disabled={!canSendChat}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={canSendChat ? t('mafia.chatPlaceholder') : t('mafia.chatLocked')}
                  className="flex-1 h-10 px-3 rounded-xl bg-black/45 border border-white/12 text-xs text-[#F4F0FA] placeholder-[#82769B] focus:outline-none focus:border-[#D4AF37] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!canSendChat || !chatText.trim()}
                  aria-label={t('common.send')}
                  className="h-10 w-10 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          </aside>
        </div>
      </div>

      {state.phase === 'finished' && state.winnerTeam && (
        <div className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#181129] border border-[#D4AF37]/50 rounded-2xl p-6 sm:p-8 w-full max-w-lg space-y-6 animate-fade-in-up">
            <div className="text-center space-y-1">
              <h2 className="font-display text-3xl font-bold text-[#F2CE5B]">
                {state.winnerTeam === 'town' ? t('mafia.winnerTown') : t('mafia.winnerMafia')}
              </h2>
              <p className="text-sm text-[#CFC7DC]">{t(`mafia.team.${state.winnerTeam}`)}</p>
            </div>
            <div className="max-h-64 overflow-y-auto hub-scroll divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {state.players.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <span className={p.alive ? 'text-[#F4F0FA] font-medium' : 'text-[#8C80A6] line-through'}>
                    #{p.seat} {p.name}
                  </span>
                  {p.revealedRole && (
                    <span className={`font-semibold text-xs ${getRoleMeta(p.revealedRole).color}`}>
                      {t(`mafia.role.${p.revealedRole}`)}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    activeRoomCode && fbRoom
                      ? handleStartOnlineMatch(true)
                      : send({ type: 'mafia:start', allowFillBots: true })
                  }
                  className="flex-1 h-12 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-sm cursor-pointer"
                >
                  {t('common.playAgain')}
                </button>
              )}
              <button
                type="button"
                onClick={handleLeaveOnlineRoom}
                className="flex-1 h-12 rounded-xl bg-[#24193A] hover:bg-[#312250] border border-white/15 text-[#F4F0FA] font-semibold text-sm cursor-pointer"
              >
                {t('common.leaveRoom')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
