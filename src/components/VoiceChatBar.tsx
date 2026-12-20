import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneCall, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import type { Language, PlayerIdentity } from '../types/hub';
import { translate } from '../i18n/translations';
import { gameSocket } from '../services/socketClient';

interface VoicePeer {
  playerId: string;
  name: string;
  muted: boolean;
  speaking: boolean;
}

interface VoiceChatBarProps {
  /** Strictly room-scoped channel, e.g. "uno:AB12CD" or "mafia:XY34ZW" */
  channelId: string;
  identity: PlayerIdentity;
  lang: Language;
  botSpeechEnabled: boolean;
  onToggleBotSpeech: () => void;
  /** Optional soft lock (e.g. Mafia night for town players) */
  talkLocked?: boolean;
  lockLabel?: string;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function VoiceChatBar({
  channelId,
  identity,
  lang,
  botSpeechEnabled,
  onToggleBotSpeech,
  talkLocked = false,
  lockLabel,
}: VoiceChatBarProps) {
  const t = (key: string) => translate(lang, key);

  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [micError, setMicError] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const joinedRef = useRef(false);
  const mutedRef = useRef(false);

  mutedRef.current = muted || talkLocked;

  // Apply mute state to outgoing audio track immediately when muted or talkLocked changes
  useEffect(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !(muted || talkLocked);
      });
    }
    if (joinedRef.current) {
      gameSocket.send({
        type: 'voice:state',
        channel: channelId,
        playerId: identity.id,
        muted: muted || talkLocked,
        speaking: (muted || talkLocked) ? false : speakingRef.current,
      });
    }
  }, [muted, talkLocked, channelId, identity.id]);

  const cleanupPeer = (peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.close();
      pcsRef.current.delete(peerId);
    }
    const el = audioElsRef.current.get(peerId);
    if (el) {
      el.srcObject = null;
      el.remove();
      audioElsRef.current.delete(peerId);
    }
  };

  const leaveVoice = () => {
    if (joinedRef.current) {
      gameSocket.send({
        type: 'voice:leave',
        channel: channelId,
        playerId: identity.id,
      });
    }
    joinedRef.current = false;
    setJoined(false);
    setSpeaking(false);
    speakingRef.current = false;
    setPeers([]);

    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    for (const peerId of [...pcsRef.current.keys()]) {
      cleanupPeer(peerId);
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
  };

  const createPeerConnection = (remoteId: string, isInitiator: boolean) => {
    if (pcsRef.current.has(remoteId)) return pcsRef.current.get(remoteId)!;
    const pc = new RTCPeerConnection(ICE_SERVERS);
    pcsRef.current.set(remoteId, pc);

    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        gameSocket.send({
          type: 'voice:ice',
          channel: channelId,
          playerId: identity.id,
          toPlayerId: remoteId,
          candidate: ev.candidate,
        });
      }
    };

    pc.ontrack = (ev) => {
      let el = audioElsRef.current.get(remoteId);
      if (!el) {
        el = document.createElement('audio');
        el.autoplay = true;
        el.setAttribute('playsinline', 'true');
        el.style.display = 'none';
        document.body.appendChild(el);
        audioElsRef.current.set(remoteId, el);
      }
      el.srcObject = ev.streams[0];
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanupPeer(remoteId);
      }
    };

    if (isInitiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (pc.localDescription) {
            gameSocket.send({
              type: 'voice:offer',
              channel: channelId,
              playerId: identity.id,
              toPlayerId: remoteId,
              sdp: pc.localDescription,
            });
          }
        })
        .catch(() => undefined);
    }

    return pc;
  };

  const startSpeakingMonitor = (stream: MediaStream) => {
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastEmit = 0;

      const loop = (ts: number) => {
        if (!joinedRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const isNowSpeaking = !mutedRef.current && avg > 18;

        if (isNowSpeaking !== speakingRef.current && ts - lastEmit > 180) {
          speakingRef.current = isNowSpeaking;
          lastEmit = ts;
          setSpeaking(isNowSpeaking);
          gameSocket.send({
            type: 'voice:state',
            channel: channelId,
            playerId: identity.id,
            muted: mutedRef.current,
            speaking: isNowSpeaking,
          });
        }
        analyserRafRef.current = requestAnimationFrame(loop);
      };
      analyserRafRef.current = requestAnimationFrame(loop);
    } catch {
      // Speaking indicator optional
    }
  };

  const joinVoice = async () => {
    setMicError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError(t('voice.unsupported'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      stream.getAudioTracks().forEach((tr) => {
        tr.enabled = !mutedRef.current;
      });
      joinedRef.current = true;
      setJoined(true);
      startSpeakingMonitor(stream);

      gameSocket.send({
        type: 'voice:join',
        channel: channelId,
        playerId: identity.id,
        name: identity.name,
        muted: mutedRef.current,
      });
    } catch {
      setMicError(t('voice.micDenied'));
    }
  };

  // Subscribe to WebRTC signaling messages for this exact room channel
  useEffect(() => {
    const unsub = gameSocket.subscribe(async (msg) => {
      if (msg.channel !== channelId) return;
      const type = String(msg.type || '');

      if (type === 'voice:peers') {
        const list = (msg.peers as VoicePeer[]) || [];
        setPeers(list);
        if (joinedRef.current) {
          for (const p of list) {
            if (p.playerId !== identity.id && !pcsRef.current.has(p.playerId)) {
              // Deterministic initiator avoids glare between two joining peers
              const shouldInitiate = identity.id < p.playerId;
              createPeerConnection(p.playerId, shouldInitiate);
            }
          }
        }
      } else if (type === 'voice:peerLeft') {
        const leftId = String(msg.playerId || '');
        if (leftId) cleanupPeer(leftId);
      } else if (type === 'voice:offer' && joinedRef.current) {
        const fromId = String(msg.fromPlayerId || '');
        if (!fromId || fromId === identity.id) return;
        const pc = createPeerConnection(fromId, false);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            gameSocket.send({
              type: 'voice:answer',
              channel: channelId,
              playerId: identity.id,
              toPlayerId: fromId,
              sdp: pc.localDescription,
            });
          }
        } catch {
          // Ignore stale offer
        }
      } else if (type === 'voice:answer' && joinedRef.current) {
        const fromId = String(msg.fromPlayerId || '');
        const pc = pcsRef.current.get(fromId);
        if (pc && pc.signalingState === 'have-local-offer') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          } catch {
            // Ignore stale answer
          }
        }
      } else if (type === 'voice:ice' && joinedRef.current) {
        const fromId = String(msg.fromPlayerId || '');
        const pc = pcsRef.current.get(fromId);
        if (pc && msg.candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
          } catch {
            // Ignore invalid candidate
          }
        }
      }
    });

    return () => {
      unsub();
      leaveVoice();
    };
  }, [channelId, identity.id]);

  const activeSpeakerNames = peers.filter((p) => p.speaking && !p.muted).map((p) => p.name);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 bg-black/45 backdrop-blur-md border border-white/12 rounded-xl px-3.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {!joined ? (
          <button
            type="button"
            onClick={joinVoice}
            className="h-9 px-3.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <PhoneCall size={14} />
            <span>{t('voice.join')}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={talkLocked}
              onClick={() => setMuted((m) => !m)}
              className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                muted || talkLocked
                  ? 'bg-rose-600/85 hover:bg-rose-500 text-white'
                  : speaking
                    ? 'bg-emerald-500 text-[#07150F] ring-2 ring-emerald-300'
                    : 'bg-emerald-600/85 hover:bg-emerald-500 text-white'
              }`}
            >
              {muted || talkLocked ? <MicOff size={14} /> : <Mic size={14} />}
              <span>{muted || talkLocked ? t('voice.muted') : t('voice.live')}</span>
            </button>

            <button
              type="button"
              onClick={leaveVoice}
              className="h-9 px-3 rounded-lg bg-white/10 hover:bg-rose-500/30 text-[#F4F0FA] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <PhoneOff size={14} />
              <span>{t('voice.leave')}</span>
            </button>
          </>
        )}

        {/* Bot Voice (TTS in Selected Language) Toggle */}
        <button
          type="button"
          onClick={onToggleBotSpeech}
          className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
            botSpeechEnabled
              ? 'bg-[#D4AF37]/20 border-[#D4AF37]/60 text-[#F2CE5B]'
              : 'bg-white/5 border-white/12 text-[#B7ACCB] hover:text-[#F4F0FA]'
          }`}
        >
          {botSpeechEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{t('voice.botSpeech')}</span>
        </button>
      </div>

      {/* Right Info: Active speakers, peer count, or error */}
      <div className="flex items-center gap-2 text-xs text-[#CFC7DC] min-w-0">
        {micError ? (
          <span className="text-rose-300 truncate">{micError}</span>
        ) : talkLocked && lockLabel ? (
          <span className="text-amber-300/90 truncate">{lockLabel}</span>
        ) : activeSpeakerNames.length > 0 ? (
          <span className="text-emerald-300 font-medium truncate">
            {t('voice.speaking')}: {activeSpeakerNames.join(', ')}
          </span>
        ) : joined ? (
          <span className="tabular-nums text-[#BDB3CE]">
            {peers.length} {t('voice.inVoice')}
          </span>
        ) : (
          <span className="text-[#9F93B5] hidden sm:inline">{t('voice.readyHint')}</span>
        )}
      </div>
    </div>
  );
}
