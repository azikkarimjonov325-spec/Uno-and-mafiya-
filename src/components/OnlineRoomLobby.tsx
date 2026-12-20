import React, { useEffect, useState } from 'react';
import { Bot, Check, CheckCircle2, Clock, Copy, Trash2, Wifi, WifiOff } from 'lucide-react';
import type { Language } from '../types/hub';
import type { RealtimeRoomMeta, RealtimeRoomPlayer } from '../lib/realtimeRooms';
import { translate } from '../i18n/translations';
import { AvatarBadge } from './AvatarBadge';

interface OnlineRoomLobbyProps {
  title: string;
  lang: Language;
  room: RealtimeRoomMeta;
  players: RealtimeRoomPlayer[];
  myId: string;
  accentClass: string;
  startButtonClass: string;
  onToggleReady: (ready: boolean) => void;
  onLeave: () => void;
  onStart: () => void;
  onCleanupOffline: (playerId: string) => void;
  onAddBot?: () => void;
  onRemoveBot?: (botId: string) => void;
  extraControls?: React.ReactNode;
  extraInfo?: React.ReactNode;
}

export function OnlineRoomLobby({
  title,
  lang,
  room,
  players,
  myId,
  accentClass,
  startButtonClass,
  onToggleReady,
  onLeave,
  onStart,
  onCleanupOffline,
  onAddBot,
  onRemoveBot,
  extraControls,
  extraInfo,
}: OnlineRoomLobbyProps) {
  const t = (key: string, params?: Record<string, string | number>) => translate(lang, key, params);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const isHost = room.hostId === myId;
  const me = players.find((p) => p.playerId === myId);

  const effectiveStatus = (p: RealtimeRoomPlayer) => {
    if (p.isBot) return 'online';
    if (p.status === 'offline' || nowMs - p.lastSeenMs > 40000) return 'offline';
    if (p.status === 'away' || nowMs - p.lastSeenMs > 25000) return 'away';
    return 'online';
  };

  const activePlayers = players.filter((p) => effectiveStatus(p) !== 'offline');
  const meetsMinPlayers = activePlayers.length >= room.minPlayers;
  const nonHostReady = activePlayers
    .filter((p) => p.playerId !== room.hostId)
    .every((p) => p.ready);
  const canStart = isHost && meetsMinPlayers && nonHostReady;
  const openSlots = Math.max(0, room.maxPlayers - players.length);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-24 md:pb-16 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold text-[#F4F0FA]">{title}</h1>
          <p className="text-sm text-[#BFB5D1]">
            {room.isPrivate ? t('common.private') : t('common.public')} ·{' '}
            <span className="tabular-nums">
              {players.length} / {room.maxPlayers}
            </span>{' '}
            {t('common.players')} · {t('room.emptySlots', { count: openSlots })}
          </p>
        </div>
        <button
          type="button"
          onClick={onLeave}
          className="h-10 px-4 rounded-xl bg-[#24193A] hover:bg-[#2F214C] border border-white/15 text-sm text-[#F4F0FA] cursor-pointer whitespace-nowrap"
        >
          {t('common.leaveRoom')}
        </button>
      </div>

      {/* Room Code Panel */}
      <div className={`bg-[#150E22] border rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${accentClass}`}>
        <div>
          <p className="text-xs text-[#BFB5D1]">{t('common.roomCode')}</p>
          <p className="font-mono text-3xl font-bold tracking-[0.22em] text-[#F2CE5B] mt-1 tabular-nums">
            {room.code}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="h-11 px-5 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          <span>{copied ? t('common.copied') : t('common.copyCode')}</span>
        </button>
      </div>

      {extraInfo}

      {/* Real-Time Connected Players List */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {players.map((p) => {
          const st = effectiveStatus(p);
          const isMe = p.playerId === myId;
          return (
            <div
              key={p.playerId}
              className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                st === 'offline'
                  ? 'bg-black/40 border-white/[0.06] opacity-70'
                  : p.ready
                    ? 'bg-[#171226] border-emerald-400/40'
                    : 'bg-[#150E22] border-white/10'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <AvatarBadge avatarId={p.avatarId} size="md" className={st === 'offline' ? 'grayscale' : ''} />
                <div className="min-w-0">
                  <p className="font-medium text-[#F4F0FA] truncate">
                    {p.name}
                    {isMe ? ` (${t('common.you')})` : ''}
                  </p>
                  <p className="text-xs flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="text-[#A599BC] inline-flex items-center gap-1">
                      {p.isBot ? (
                        <>
                          <Bot size={12} className="text-sky-300" />
                          <span className="text-sky-300">{t('room.bot')}</span>
                        </>
                      ) : p.isHost ? (
                        t('common.host')
                      ) : (
                        t('common.players')
                      )}
                    </span>
                    <span aria-hidden="true" className="text-[#695F7D]">·</span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        st === 'online'
                          ? 'text-emerald-300'
                          : st === 'away'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }`}
                    >
                      {st === 'offline' ? <WifiOff size={12} /> : <Wifi size={12} />}
                      {t(`room.${st}`)}
                    </span>
                    <span aria-hidden="true" className="text-[#695F7D]">·</span>
                    <span className={p.ready ? 'text-emerald-300 font-medium inline-flex items-center gap-1' : 'text-[#9F93B5] inline-flex items-center gap-1'}>
                      {p.ready ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                      {p.ready ? t('room.ready') : t('room.notReady')}
                    </span>
                  </p>
                </div>
              </div>

              {isHost && p.isBot && onRemoveBot && (
                <button
                  type="button"
                  onClick={() => onRemoveBot(p.playerId)}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                  title={t('room.removeBot')}
                >
                  <Trash2 size={13} />
                  <span>{t('room.removeBot')}</span>
                </button>
              )}

              {isHost && !p.isBot && st === 'offline' && p.playerId !== myId && (
                <button
                  type="button"
                  onClick={() => onCleanupOffline(p.playerId)}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                  title={t('room.kickOffline')}
                >
                  <Trash2 size={13} />
                  <span>{t('room.kickOffline')}</span>
                </button>
              )}
            </div>
          );
        })}
      </section>

      {/* Ready / Not Ready + Host Start Bar */}
      <section className="flex flex-col gap-4 border-t border-white/[0.08] pt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {me && !isHost && (
              <>
                <button
                  type="button"
                  onClick={() => onToggleReady(true)}
                  className={`h-11 px-5 rounded-xl font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap ${
                    me.ready
                      ? 'bg-emerald-500 text-[#07150F]'
                      : 'bg-[#1E1633] hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                  }`}
                >
                  {t('room.ready')}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleReady(false)}
                  className={`h-11 px-5 rounded-xl font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap ${
                    !me.ready
                      ? 'bg-amber-500/25 border border-amber-400/60 text-amber-200'
                      : 'bg-[#1E1633] hover:bg-white/10 border border-white/15 text-[#CFC7DC]'
                  }`}
                >
                  {t('room.notReady')}
                </button>
              </>
            )}
            {isHost && onAddBot && openSlots > 0 && (
              <button
                type="button"
                onClick={onAddBot}
                className="h-11 px-4 rounded-xl bg-[#1E1633] hover:bg-sky-500/20 border border-sky-400/40 text-sky-200 font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Bot size={16} />
                <span>{t('common.addBot')}</span>
              </button>
            )}
            {extraControls}
          </div>

          {isHost && (
            <button
              type="button"
              disabled={!canStart}
              onClick={onStart}
              className={`h-12 px-8 rounded-xl font-semibold text-sm transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${startButtonClass}`}
            >
              {t('common.startGame')}
            </button>
          )}
        </div>

        {!meetsMinPlayers && (
          <p className="text-xs text-amber-300/90">
            {t('room.needMinPlayers', { min: room.minPlayers })}
          </p>
        )}
        {meetsMinPlayers && !nonHostReady && (
          <p className="text-xs text-amber-300/90">{t('room.needAllReady')}</p>
        )}
      </section>
    </main>
  );
}
