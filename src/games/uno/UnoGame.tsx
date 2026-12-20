import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Crown,
  Lock,
  RotateCcw,
  RotateCw,
  Trophy,
  Users,
} from 'lucide-react';
import type { AppSettings, Language, PlayerIdentity } from '../../types/hub';
import type { UnoCard, UnoClientState, UnoColor } from '../../types/uno';
import { translate } from '../../i18n/translations';
import { gameSocket } from '../../services/socketClient';
import { soundFX } from '../../services/soundEffects';
import { speakBotLine } from '../../services/botSpeech';
import { yandexGameplayStart, yandexGameplayStop } from '../../services/yandexGames';
import {
  addBotToRealtimeRoom,
  cleanupStalePlayer,
  createRealtimeRoom,
  joinRealtimeRoom,
  leaveRealtimeRoom,
  removeBotFromRealtimeRoom,
  startOnlineGameSession,
  subscribePublicRooms,
  subscribeRealtimeRoom,
  togglePlayerReady,
  updatePlayerPresence,
  updateUnoRoomStackRule,
  type RealtimeRoomMeta,
  type RealtimeRoomPlayer,
} from '../../lib/realtimeRooms';
import { AvatarBadge } from '../../components/AvatarBadge';
import { VoiceChatBar } from '../../components/VoiceChatBar';
import { OnlineRoomLobby } from '../../components/OnlineRoomLobby';
import { UNO_COLOR_STYLES, UnoCardBack, UnoCardView } from './UnoCardView';

interface UnoGameProps {
  lang: Language;
  identity: PlayerIdentity;
  settings: AppSettings;
  initialMode?: 'bots' | 'rooms' | null;
  signingIn: boolean;
  onSignIn: () => void;
  onToggleBotSpeech: () => void;
  onExitHub: () => void;
  onMatchFinished: (result: {
    gameType: 'uno';
    mode: 'bots' | 'online';
    outcome: 'win' | 'loss';
    score: number;
    playersCount: number;
    roleOrNote: string;
  }) => void;
}

function isCardPlayableClient(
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

export function UnoGame({
  lang,
  identity,
  settings,
  initialMode,
  signingIn,
  onSignIn,
  onToggleBotSpeech,
  onExitHub,
  onMatchFinished,
}: UnoGameProps) {
  const t = (key: string, params?: Record<string, string | number>) => translate(lang, key, params);

  // Active gameplay state (WebSocket authoritative)
  const [state, setState] = useState<UnoClientState | null>(null);

  // Real-time Firebase online room lobby state (completely independent uno_rooms collection)
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [fbRoom, setFbRoom] = useState<RealtimeRoomMeta | null>(null);
  const [fbPlayers, setFbPlayers] = useState<RealtimeRoomPlayer[]>([]);
  const [publicRooms, setPublicRooms] = useState<RealtimeRoomMeta[]>([]);

  const [joinCode, setJoinCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingWildCard, setPendingWildCard] = useState<UnoCard | null>(null);

  const autoLaunchedRef = useRef(false);
  const recordedRoundRef = useRef<string | null>(null);
  const lastLogIdRef = useRef<string | null>(null);
  const lastBotSpeechIdRef = useRef<string | null>(null);
  const syncedStartCodeRef = useRef<string | null>(null);
  const enteredSessionRef = useRef<string | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const fbRoomRef = useRef<RealtimeRoomMeta | null>(null);
  const fbPlayersRef = useRef<RealtimeRoomPlayer[]>([]);
  const wsCodeRef = useRef<string | null>(null);

  activeCodeRef.current = activeRoomCode;
  fbRoomRef.current = fbRoom;
  fbPlayersRef.current = fbPlayers;
  wsCodeRef.current = state?.roomCode || null;

  const buildUnoSyncPayload = (room: RealtimeRoomMeta, players: RealtimeRoomPlayer[]) => {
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

    return {
      type: 'uno:syncStart',
      code: room.code,
      sessionId: room.sessionId,
      firstTurnId: room.initialState?.firstTurnId || orderedRoster[0]?.id,
      hostId: room.hostId,
      isPrivate: room.isPrivate,
      stackDrawCards: room.stackDrawCards !== false,
      roster: orderedRoster,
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

  // Subscribe to WebSocket UNO gameplay events & automatic reconnect recovery
  useEffect(() => {
    const unsub = gameSocket.subscribe((msg) => {
      if (msg.type === 'uno:state') {
        const next = msg.state as UnoClientState;
        setState(next);
        setErrorMsg(null);
      } else if (msg.type === 'uno:left') {
        setState(null);
      } else if (msg.type === 'uno:error') {
        const code = String(msg.error || '');
        if (code === 'ROOM_NOT_FOUND') setErrorMsg(t('common.errNotFound'));
        else if (code === 'ROOM_FULL') setErrorMsg(t('common.errFull'));
        else if (code === 'GAME_ALREADY_STARTED') setErrorMsg(t('common.errStarted'));
        else setErrorMsg(t('common.errGeneric'));
      }
    });

    const unsubReconnect = gameSocket.onReconnect(() => {
      const activeRoom = fbRoomRef.current;
      if (activeRoom && activeRoom.status === 'playing') {
        send(buildUnoSyncPayload(activeRoom, fbPlayersRef.current));
      } else if (wsCodeRef.current) {
        send({ type: 'uno:attach', code: wsCodeRef.current });
      }
    });

    return () => {
      unsub();
      unsubReconnect();
      yandexGameplayStop();
    };
  }, [identity.id, identity.name, identity.avatarId]);

  // Subscribe to live public UNO rooms when signed in
  useEffect(() => {
    if (identity.isGuest || activeRoomCode || state) {
      setPublicRooms([]);
      return;
    }
    const unsub = subscribePublicRooms('uno', (rooms) => {
      setPublicRooms(rooms);
    });
    return unsub;
  }, [identity.isGuest, activeRoomCode, state]);

  // Subscribe to active Firebase UNO room + live player roster + presence heartbeat
  useEffect(() => {
    if (!activeRoomCode || identity.isGuest) return;
    const code = activeRoomCode;

    const unsub = subscribeRealtimeRoom(
      'uno',
      code,
      (room) => {
        setFbRoom(room);
        if (!room) {
          setActiveRoomCode(null);
          setFbPlayers([]);
          setState(null);
          syncedStartCodeRef.current = null;
          enteredSessionRef.current = null;
        }
      },
      (players) => {
        setFbPlayers(players);
      },
    );

    const heartbeat = setInterval(() => {
      const vis = document.visibilityState === 'hidden' ? 'away' : 'online';
      updatePlayerPresence('uno', code, identity.id, vis);
    }, 10000);

    const onVisibility = () => {
      updatePlayerPresence(
        'uno',
        code,
        identity.id,
        document.visibilityState === 'hidden' ? 'away' : 'online',
      );
    };

    const onUnload = () => {
      updatePlayerPresence('uno', code, identity.id, 'offline');
    };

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

  // When Firebase room transitions to 'playing', BOTH host and guest immediately sync the SAME sessionId
  useEffect(() => {
    if (!fbRoom || fbRoom.status !== 'playing') return;
    const sessionKey = `${fbRoom.code}:${fbRoom.sessionId || 'playing'}`;

    // Already displaying this exact live game session — do not re-initialize or re-navigate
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

    const payload = buildUnoSyncPayload(fbRoom, fbPlayers);
    if (payload.roster.length < fbRoom.minPlayers) return;

    if (syncedStartCodeRef.current !== sessionKey) {
      syncedStartCodeRef.current = sessionKey;
      enteredSessionRef.current = sessionKey;
      send(payload);
    }

    // Resilient retry in case WS was briefly connecting/switching when the host pressed Start
    const retry = setInterval(() => {
      const latestRoom = fbRoomRef.current;
      if (!latestRoom || latestRoom.status !== 'playing') return;
      send(buildUnoSyncPayload(latestRoom, fbPlayersRef.current));
    }, 2000);

    return () => clearInterval(retry);
  }, [
    fbRoom?.status,
    fbRoom?.code,
    fbRoom?.sessionId,
    fbRoom?.playersSnapshot,
    fbPlayers.length,
    state?.roomCode,
    state?.sessionId,
    state?.phase,
  ]);

  // Auto-launch instant solo bot room when launched directly from Home Card "Play vs Bots"
  useEffect(() => {
    if (initialMode === 'bots' && !autoLaunchedRef.current && !state && !activeRoomCode) {
      autoLaunchedRef.current = true;
      soundFX.click();
      send({ type: 'uno:create', isPrivate: true, botCount: 3, autoStart: true });
    }
  }, [initialMode]);

  // Audio FX, localized bot speech playback, and match recording
  useEffect(() => {
    if (!state) return;
    if (state.phase === 'playing') {
      yandexGameplayStart();
    } else if (state.phase === 'finished') {
      yandexGameplayStop();
      const roundKey = `${state.roomCode}_${state.roundNumber}`;
      if (recordedRoundRef.current !== roundKey) {
        recordedRoundRef.current = roundKey;
        const won = state.winnerId === state.myId;
        if (won) soundFX.win();
        const hasRealOther = state.players.some((p) => !p.isBot && p.id !== state.myId);
        onMatchFinished({
          gameType: 'uno',
          mode: hasRealOther ? 'online' : 'bots',
          outcome: won ? 'win' : 'loss',
          score: won ? state.winnerScoreEarned : 0,
          playersCount: state.players.length,
          roleOrNote: won ? `Round ${state.roundNumber} Winner` : `Round ${state.roundNumber}`,
        });
      }
    }

    const latestLog = state.logs[state.logs.length - 1];
    if (latestLog && latestLog.id !== lastLogIdRef.current) {
      lastLogIdRef.current = latestLog.id;
      if (latestLog.key === 'uno.log.played') soundFX.cardPlay();
      else if (latestLog.key === 'uno.log.drew' || latestLog.key === 'uno.log.drewPlayable' || latestLog.key === 'uno.log.drewPenalty') soundFX.cardDraw();
      else if (latestLog.key === 'uno.log.calledUno' || latestLog.key === 'uno.log.caughtUno') soundFX.unoAlert();
    }

    if (state.lastBotSpeech && state.lastBotSpeech.id !== lastBotSpeechIdRef.current) {
      lastBotSpeechIdRef.current = state.lastBotSpeech.id;
      const localizedParams = state.lastBotSpeech.params?.color
        ? { ...state.lastBotSpeech.params, color: t(`uno.color.${state.lastBotSpeech.params.color}`) }
        : state.lastBotSpeech.params;
      speakBotLine(t(state.lastBotSpeech.key, localizedParams), lang, state.lastBotSpeech.playerName);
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
      const room = await createRealtimeRoom('uno', identity, { isPrivate, maxPlayers: 4, stackDrawCards: true });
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
      const res = await joinRealtimeRoom('uno', rawCode, identity);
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
    setActiveRoomCode(null);
    setFbRoom(null);
    setFbPlayers([]);
    syncedStartCodeRef.current = null;
    enteredSessionRef.current = null;
    if (state) send({ type: 'uno:leave' });
    setState(null);
    if (code && !identity.isGuest) {
      await leaveRealtimeRoom('uno', code, identity.id);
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
      const updated = await startOnlineGameSession('uno', fbRoom.code, identity.id, sourcePlayers, {
        allowRestart,
      });
      if (updated) {
        setFbRoom(updated);
      }
    } catch {
      setErrorMsg(t('common.errGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleCardClick = (card: UnoCard) => {
    if (!state || state.phase !== 'playing' || state.currentTurnId !== state.myId) return;
    if (state.mustPassOrPlayDrawnId && state.mustPassOrPlayDrawnId !== card.id) return;
    const ok = isCardPlayableClient(
      card,
      state.topCard,
      state.activeColor,
      state.pendingDrawCount,
      state.settings.stackDrawCards,
    );
    if (!ok) return;

    if (card.color === 'wild') setPendingWildCard(card);
    else send({ type: 'uno:play', cardId: card.id });
  };

  const handleChooseWildColor = (color: UnoColor) => {
    if (!pendingWildCard) return;
    send({ type: 'uno:play', cardId: pendingWildCard.id, chosenColor: color });
    setPendingWildCard(null);
  };

  // --- REAL-TIME FIREBASE MULTIPLAYER LOBBY (ONLY while status === 'lobby') ---
  if (activeRoomCode && fbRoom && fbRoom.status === 'lobby') {
    const isHost = fbRoom.hostId === identity.id;
    return (
      <OnlineRoomLobby
        title={t('uno.title')}
        lang={lang}
        room={fbRoom}
        players={fbPlayers}
        myId={identity.id}
        accentClass="border-[#D4AF37]/35"
        startButtonClass="bg-gradient-to-r from-[#E11D48] via-[#F59E0B] to-[#E11D48] text-white hover:brightness-110"
        onToggleReady={(ready) => togglePlayerReady('uno', fbRoom.code, identity.id, ready)}
        onLeave={handleLeaveOnlineRoom}
        onStart={() => handleStartOnlineMatch(false)}
        onCleanupOffline={(pid) => cleanupStalePlayer('uno', fbRoom.code, pid)}
        onAddBot={() => addBotToRealtimeRoom('uno', fbRoom.code, identity.id, fbPlayers)}
        onRemoveBot={(botId) => removeBotFromRealtimeRoom('uno', fbRoom.code, identity.id, botId)}
        extraControls={
          <button
            type="button"
            disabled={!isHost}
            onClick={() => updateUnoRoomStackRule(fbRoom.code, !fbRoom.stackDrawCards)}
            className={`h-11 px-4 rounded-xl border text-sm font-medium flex items-center gap-2.5 cursor-pointer disabled:cursor-default ${
              fbRoom.stackDrawCards
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : 'bg-[#150E22] border-white/15 text-[#BFB5D1]'
            }`}
          >
            <ArrowRightLeft size={16} />
            <span>
              {t('uno.stackRule')}: {fbRoom.stackDrawCards ? t('settings.on') : t('settings.off')}
            </span>
          </button>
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
      <main className="min-h-[calc(100vh-4rem)] flex flex-col items-center justify-center px-4 py-12 bg-[radial-gradient(ellipse_80%_60%_at_50%_40%,#1F3D2F_0%,#13202A_45%,#0D0916_100%)]">
        <div className="w-full max-w-lg rounded-2xl bg-[#150E22]/90 border border-[#F2CE5B]/40 p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full border-2 border-[#F2CE5B]/30 border-t-[#F2CE5B] animate-spin" />
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-[#F4F0FA]">{t('uno.title')}</h1>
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
            {t('uno.title')}
          </h1>
          <p className="text-sm sm:text-base text-[#BFB5D1] max-w-2xl">
            {t('uno.subtitle')}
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
              send({ type: 'uno:create', isPrivate: true, botCount: 3, autoStart: true });
            }}
            className="p-6 rounded-2xl bg-gradient-to-br from-[#E11D48]/90 via-[#BE123C] to-[#7F1D1D] border border-rose-300/30 text-left space-y-2 hover:brightness-110 transition-all cursor-pointer"
          >
            <span className="font-display text-xl font-bold text-white block">
              {t('common.quickBots')}
            </span>
            <span className="text-sm text-rose-100/90 block">{t('home.unoTag')}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateOnlineRoom(true)}
            className="p-6 rounded-2xl bg-[#181129] hover:bg-[#211738] border border-white/15 text-left space-y-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="font-display text-xl font-bold text-[#F2CE5B] inline-flex items-center gap-2">
              <Lock size={18} />
              {t('common.createPrivate')}
            </span>
            <span className="text-sm text-[#BFB5D1] block">
              {t('common.roomCode')} · 2–4 {t('common.players')}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateOnlineRoom(false)}
            className="p-6 rounded-2xl bg-[#181129] hover:bg-[#211738] border border-white/15 text-left space-y-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="font-display text-xl font-bold text-[#F4F0FA] inline-flex items-center gap-2">
              <Users size={18} className="text-emerald-400" />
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
              className="flex-1 h-12 px-4 rounded-xl bg-[#0D0916] border border-white/15 font-mono uppercase tracking-[0.2em] text-base text-[#F4F0FA] placeholder:tracking-normal placeholder:font-sans placeholder-[#7B6F92] focus:outline-none focus:border-[#F2CE5B]"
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
                      <span className="font-mono font-semibold text-[#F2CE5B] tracking-widest">
                        {r.code}
                      </span>
                      <span className="text-[#786D8E]">·</span>
                      <span className="text-[#F4F0FA]">{r.hostName}</span>
                      <span className="text-[#786D8E]">·</span>
                      <span className="text-[#BDB3CE] tabular-nums">
                        {r.playerCount}/{r.maxPlayers}
                      </span>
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

        <section className="border-t border-white/[0.08] pt-6 space-y-1.5">
          <h3 className="font-display text-base font-semibold text-[#F4F0FA]">
            {t('uno.rulesHeading')}
          </h3>
          <p className="text-sm text-[#B7ACCB] max-w-3xl leading-relaxed">{t('uno.rulesBody')}</p>
        </section>
      </main>
    );
  }

  // --- ACTIVE COLORFUL UNO TABLE VIEW ---
  const isHost = state.hostId === state.myId;
  const isMyTurn = state.currentTurnId === state.myId;
  const currentPlayer = state.players.find((p) => p.id === state.currentTurnId);
  const me = state.players.find((p) => p.id === state.myId);
  const opponents = state.players.filter((p) => p.id !== state.myId);
  const winner = state.players.find((p) => p.id === state.winnerId);
  const catchablePlayer =
    state.unoCatchableId && state.unoCatchableId !== state.myId
      ? state.players.find((p) => p.id === state.unoCatchableId)
      : null;
  const activeStyle = UNO_COLOR_STYLES[state.activeColor];

  return (
    <main className="min-h-[calc(100vh-4rem)] pb-20 md:pb-8 flex flex-col justify-between bg-[radial-gradient(ellipse_80%_60%_at_50%_40%,#1F3D2F_0%,#13202A_45%,#0D0916_100%)]">
      <div className="max-w-7xl w-full mx-auto px-4 pt-4 pb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleLeaveOnlineRoom}
            className="h-10 px-3.5 rounded-xl bg-black/40 hover:bg-black/60 border border-white/15 text-xs sm:text-sm font-medium text-[#F4F0FA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft size={15} />
            <span>{t('common.leaveRoom')}</span>
          </button>
          <span className="font-mono text-xs sm:text-sm text-[#F2CE5B] tracking-widest tabular-nums">
            {state.roomCode}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs sm:text-sm text-[#E5E0F0]">
          <span className="inline-flex items-center gap-1.5 font-medium">
            {state.direction === 1 ? <RotateCw size={15} className="text-[#F2CE5B]" /> : <RotateCcw size={15} className="text-[#F2CE5B]" />}
            <span className="hidden sm:inline">
              {state.direction === 1 ? t('uno.directionCW') : t('uno.directionCCW')}
            </span>
          </span>
          <span className="text-white/30">·</span>
          <span className="inline-flex items-center gap-2 font-medium">
            <span className={`w-3.5 h-3.5 rounded-full border border-white/80 ${activeStyle.dot}`} />
            <span>{t(`uno.color.${state.activeColor}`)}</span>
          </span>
        </div>
      </div>

      {/* Live Room Audio Chat Bar */}
      <div className="max-w-7xl w-full mx-auto px-4 pb-2">
        <VoiceChatBar
          channelId={`uno:${state.roomCode}`}
          identity={identity}
          lang={lang}
          botSpeechEnabled={settings.botSpeechEnabled}
          onToggleBotSpeech={onToggleBotSpeech}
        />
      </div>

      {/* Opponents Row */}
      <div className="max-w-6xl w-full mx-auto px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3 justify-items-center">
        {opponents.map((opp) => {
          const isTurn = state.currentTurnId === opp.id;
          const botSpeech =
            state.lastBotSpeech && state.lastBotSpeech.playerId === opp.id
              ? state.lastBotSpeech
              : null;
          const botSpeechText = botSpeech
            ? t(
                botSpeech.key,
                botSpeech.params?.color
                  ? { ...botSpeech.params, color: t(`uno.color.${botSpeech.params.color}`) }
                  : botSpeech.params,
              )
            : null;
          return (
            <div
              key={opp.id}
              className={`w-full max-w-[280px] p-3.5 rounded-2xl border transition-all space-y-2 ${
                isTurn
                  ? 'bg-[#1D1332]/90 border-[#F2CE5B] shadow-[0_0_24px_-4px_rgba(242,206,91,0.45)]'
                  : 'bg-black/35 border-white/10'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarBadge avatarId={opp.avatarId} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F4F0FA] truncate">{opp.name}</p>
                    <p className="text-xs text-[#C4BAD6] tabular-nums">
                      {t('uno.cardsLeft', { count: opp.cardCount })}
                      {opp.calledUno ? ` · ${t('uno.calledBadge')}` : ''}
                    </p>
                  </div>
                </div>
                <UnoCardBack size="sm" count={opp.cardCount} />
              </div>
              {botSpeechText && (
                <p className="text-xs text-[#F2CE5B] bg-white/[0.06] rounded-lg px-2.5 py-1.5 leading-snug animate-fade-in-up">
                  “{botSpeechText}”
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Center Battle Table */}
      <div className="max-w-5xl w-full mx-auto px-4 py-4 flex flex-col items-center gap-4">
        <div
          className={`px-5 py-2 rounded-xl text-sm font-semibold flex items-center gap-2.5 ${
            isMyTurn ? 'bg-[#F2CE5B] text-[#110B1B]' : 'bg-black/45 border border-white/15 text-[#E8E2F2]'
          }`}
        >
          <span>
            {state.phase === 'finished' && winner
              ? t('uno.victory', { name: winner.name })
              : isMyTurn
                ? t('uno.yourTurn')
                : t('uno.waitingFor', { name: currentPlayer?.name || '...' })}
          </span>
          {state.pendingDrawCount > 0 && (
            <span className="font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md text-xs">
              {t('uno.pendingDraw', { count: state.pendingDrawCount })}
            </span>
          )}
        </div>

        <div className="flex items-center justify-center gap-8 sm:gap-12 py-2">
          <div className="flex flex-col items-center gap-2">
            <UnoCardBack
              size="lg"
              count={state.deckCount}
              onClick={
                isMyTurn && state.phase === 'playing' && !state.mustPassOrPlayDrawnId
                  ? () => send({ type: 'uno:draw' })
                  : undefined
              }
            />
            <span className="text-xs font-medium text-[#D5CCE4]">
              {state.pendingDrawCount > 0 && isMyTurn ? `+${state.pendingDrawCount}` : t('uno.drawPile')}
            </span>
          </div>

          <div className="flex flex-col items-center gap-2">
            {state.topCard && (
              <UnoCardView card={state.topCard} size="lg" className="animate-card-deal shadow-2xl" />
            )}
            <span className="text-xs font-medium text-[#D5CCE4] inline-flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${activeStyle.dot}`} />
              {t(`uno.color.${state.activeColor}`)}
            </span>
          </div>
        </div>

        {state.phase === 'playing' && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={!me || me.cardCount > 2}
              onClick={() => send({ type: 'uno:callUno' })}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-[#E11D48] to-[#F59E0B] text-white font-display font-bold text-sm tracking-wide hover:brightness-110 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shadow-lg"
            >
              {t('uno.callUno')}
            </button>
            {catchablePlayer && (
              <button
                type="button"
                onClick={() => send({ type: 'uno:callUno' })}
                className="h-11 px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm cursor-pointer animate-fade-in-up"
              >
                {t('uno.catchUno', { name: catchablePlayer.name })}
              </button>
            )}
            {isMyTurn && state.mustPassOrPlayDrawnId && (
              <button
                type="button"
                onClick={() => send({ type: 'uno:pass' })}
                className="h-11 px-5 rounded-xl bg-[#24193A] hover:bg-[#312250] border border-white/25 text-[#F4F0FA] font-semibold text-sm cursor-pointer"
              >
                {t('uno.pass')}
              </button>
            )}
          </div>
        )}

        {state.logs.length > 0 && (
          <p className="text-xs text-[#CFC7DC] text-center max-w-md truncate">
            {t(state.logs[state.logs.length - 1].key, state.logs[state.logs.length - 1].params)}
          </p>
        )}
      </div>

      {/* Player Hand */}
      <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3 pb-2">
        <div className="flex items-center justify-between mb-2 px-1">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#E5E0F0]">
            <Crown size={14} className="text-[#F2CE5B]" />
            <span className="font-semibold">{me?.name || identity.name}</span>
            <span className="text-white/40">·</span>
            <span className="tabular-nums">{t('uno.cardsLeft', { count: state.myHand.length })}</span>
          </div>
          {me && <span className="font-mono text-xs text-[#F2CE5B] tabular-nums">{me.score} pts</span>}
        </div>
        <div className="hub-scroll overflow-x-auto pb-4 pt-5 px-2">
          <div
            className={`flex items-end justify-center min-w-max mx-auto ${
              settings.compactMobileCards ? '-space-x-6 sm:-space-x-4' : '-space-x-4 sm:-space-x-2'
            }`}
          >
            {state.myHand.map((card) => {
              const allowedByDraw = !state.mustPassOrPlayDrawnId || state.mustPassOrPlayDrawnId === card.id;
              const playable =
                state.phase === 'playing' &&
                isMyTurn &&
                allowedByDraw &&
                isCardPlayableClient(card, state.topCard, state.activeColor, state.pendingDrawCount, state.settings.stackDrawCards);
              return (
                <UnoCardView
                  key={card.id}
                  card={card}
                  playable={playable}
                  dimmed={state.phase === 'playing' && isMyTurn && !playable}
                  onClick={() => handleCardClick(card)}
                />
              );
            })}
          </div>
        </div>
      </div>

      {pendingWildCard && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#181129] border border-[#F2CE5B]/45 rounded-2xl p-6 w-full max-w-sm space-y-5 animate-fade-in-up">
            <h2 className="font-display text-xl font-bold text-[#F4F0FA] text-center">
              {t('uno.chooseColor')}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {(['red', 'blue', 'green', 'yellow'] as UnoColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleChooseWildColor(c)}
                  className={`h-20 rounded-xl font-display font-bold text-lg text-white border-2 border-white/80 hover:scale-[1.03] transition-transform cursor-pointer ${UNO_COLOR_STYLES[c].bg}`}
                >
                  {t(`uno.color.${c}`)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingWildCard(null)}
              className="w-full h-10 rounded-xl bg-white/10 hover:bg-white/15 text-sm text-[#DED7EB] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {state.phase === 'finished' && winner && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#181129] border border-[#F2CE5B]/50 rounded-2xl p-6 sm:p-8 w-full max-w-md space-y-6 text-center animate-fade-in-up">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#D4AF37]/20 flex items-center justify-center text-[#F2CE5B]">
              <Trophy size={30} />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F0FA]">
                {t('uno.victory', { name: winner.name })}
              </h2>
              <p className="font-mono text-base text-[#F2CE5B] tabular-nums">
                {t('uno.pointsEarned', { points: state.winnerScoreEarned })}
              </p>
            </div>
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-left">
              {[...state.players]
                .sort((a, b) => b.score - a.score)
                .map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between text-sm">
                    <span className="text-[#F4F0FA] font-medium">{p.name}</span>
                    <span className="font-mono text-[#F2CE5B] tabular-nums">{p.score} pts</span>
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
                      : send({ type: 'uno:start', allowFillBots: true })
                  }
                  className="flex-1 h-12 rounded-xl bg-gradient-to-r from-[#E11D48] via-[#F59E0B] to-[#E11D48] text-white font-semibold text-sm cursor-pointer"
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
