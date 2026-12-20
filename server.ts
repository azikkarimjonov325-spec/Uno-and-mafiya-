import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { UnoEngine } from './server/unoEngine.ts';
import { MafiaEngine } from './server/mafiaEngine.ts';
import type { UnoColor } from './src/types/uno.ts';

interface ClientMeta {
  ws: WebSocket;
  playerId: string;
  name: string;
  unoRoom: string | null;
  mafiaRoom: string | null;
  voiceChannel: string | null;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
}

const clients = new Set<ClientMeta>();
const voiceChannels = new Map<string, Set<ClientMeta>>();

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastVoicePeers(channel: string) {
  const members = voiceChannels.get(channel);
  if (!members) return;
  const peers = [...members].map((m) => ({
    playerId: m.playerId,
    name: m.name || 'Player',
    muted: m.voiceMuted,
    speaking: m.voiceSpeaking,
  }));
  for (const m of members) {
    sendJson(m.ws, { type: 'voice:peers', channel, peers });
  }
}

function leaveVoiceChannel(meta: ClientMeta) {
  const ch = meta.voiceChannel;
  if (!ch) return;
  const members = voiceChannels.get(ch);
  meta.voiceChannel = null;
  meta.voiceSpeaking = false;
  if (!members) return;
  members.delete(meta);
  for (const m of members) {
    sendJson(m.ws, { type: 'voice:peerLeft', channel: ch, playerId: meta.playerId });
  }
  if (members.size === 0) {
    voiceChannels.delete(ch);
  } else {
    broadcastVoicePeers(ch);
  }
}

const unoEngine = new UnoEngine((room) => {
  for (const c of clients) {
    if (c.unoRoom === room.code) {
      sendJson(c.ws, { type: 'uno:state', state: unoEngine.getClientState(room, c.playerId) });
    }
  }
});

const mafiaEngine = new MafiaEngine((room) => {
  for (const c of clients) {
    if (c.mafiaRoom === room.code) {
      sendJson(c.ws, { type: 'mafia:state', state: mafiaEngine.getClientState(room, c.playerId) });
    }
  }
});

async function startServer() {
  const app = express();
  app.use(express.json());

  // Public room directory endpoints (game-specific, completely separated)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/uno/rooms', (_req, res) => {
    res.json({ rooms: unoEngine.listPublicRooms() });
  });

  app.get('/api/mafia/rooms', (_req, res) => {
    res.json({ rooms: mafiaEngine.listPublicRooms() });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const meta: ClientMeta = {
      ws,
      playerId: '',
      name: 'Player',
      unoRoom: null,
      mafiaRoom: null,
      voiceChannel: null,
      voiceMuted: false,
      voiceSpeaking: false,
    };
    clients.add(meta);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (typeof msg.playerId === 'string' && msg.playerId.length <= 128) {
        meta.playerId = msg.playerId;
      }
      if (typeof msg.name === 'string' && msg.name.trim()) {
        meta.name = msg.name.trim().slice(0, 24);
      }

      const playerIdentity = {
        id: meta.playerId,
        name: String(msg.name || 'Player').slice(0, 24),
        avatarId: String(msg.avatarId || 'crown').slice(0, 24),
      };

      // --- UNO EVENTS (COMPLETELY INDEPENDENT) ---
      if (type === 'uno:create') {
        if (!meta.playerId) return;
        const room = unoEngine.createRoom(playerIdentity, Boolean(msg.isPrivate), Number(msg.botCount || 0));
        meta.unoRoom = room.code;
        if (msg.autoStart) {
          unoEngine.startGame(room.code, meta.playerId);
        } else {
          sendJson(ws, { type: 'uno:state', state: unoEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'uno:join') {
        if (!meta.playerId) return;
        const res = unoEngine.joinRoom(String(msg.code || ''), playerIdentity);
        if ('error' in res) {
          sendJson(ws, { type: 'uno:error', error: res.error });
        } else {
          meta.unoRoom = res.code;
          sendJson(ws, { type: 'uno:state', state: unoEngine.getClientState(res, meta.playerId) });
        }
      } else if (type === 'uno:leave' && meta.unoRoom) {
        unoEngine.leaveRoom(meta.unoRoom, meta.playerId);
        meta.unoRoom = null;
        sendJson(ws, { type: 'uno:left' });
      } else if (type === 'uno:addBot' && meta.unoRoom) {
        unoEngine.addBot(meta.unoRoom, meta.playerId);
      } else if (type === 'uno:removeBot' && meta.unoRoom) {
        unoEngine.removeBot(meta.unoRoom, meta.playerId, String(msg.botId || ''));
      } else if (type === 'uno:settings' && meta.unoRoom) {
        unoEngine.updateSettings(meta.unoRoom, meta.playerId, {
          stackDrawCards: typeof msg.stackDrawCards === 'boolean' ? msg.stackDrawCards : undefined,
        });
      } else if (type === 'uno:start' && meta.unoRoom) {
        const res = unoEngine.startGame(meta.unoRoom, meta.playerId, msg.allowFillBots !== false);
        if (res.error) sendJson(ws, { type: 'uno:error', error: res.error });
      } else if (type === 'uno:syncStart') {
        const code = String(msg.code || '').toUpperCase();
        const sessionId = typeof msg.sessionId === 'string' && msg.sessionId ? msg.sessionId.slice(0, 64) : undefined;
        const firstTurnId = typeof msg.firstTurnId === 'string' && msg.firstTurnId ? msg.firstTurnId : undefined;
        const roster = Array.isArray(msg.roster)
          ? (msg.roster as { id: string; name: string; avatarId: string; isBot?: boolean }[])
          : [];
        if (!code || !meta.playerId) return;
        const inRoster = roster.some((r) => r.id === meta.playerId && !r.isBot);
        if (roster.length > 0 && !inRoster) {
          sendJson(ws, { type: 'uno:error', error: 'NOT_IN_ROOM' });
          return;
        }
        const { room, alreadyStartedSession } = unoEngine.syncRoomFromFirestore({
          code,
          sessionId,
          hostId: String(msg.hostId || meta.playerId),
          isPrivate: Boolean(msg.isPrivate),
          stackDrawCards: msg.stackDrawCards !== false,
          roster,
        });
        meta.unoRoom = room.code;
        if (!alreadyStartedSession && room.phase === 'lobby' && (sessionId ? inRoster : room.hostId === meta.playerId)) {
          const res = unoEngine.startGame(room.code, meta.playerId, false, {
            firstTurnId,
            bypassHostCheck: Boolean(sessionId && inRoster),
          });
          if (res.error) sendJson(ws, { type: 'uno:error', error: res.error });
        } else {
          sendJson(ws, { type: 'uno:state', state: unoEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'uno:attach') {
        const code = String(msg.code || '').toUpperCase();
        const room = unoEngine.rooms.get(code);
        if (room) {
          meta.unoRoom = room.code;
          const p = room.players.find((x) => x.id === meta.playerId);
          if (p) p.connected = true;
          sendJson(ws, { type: 'uno:state', state: unoEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'uno:play' && meta.unoRoom) {
        const res = unoEngine.playCard(
          meta.unoRoom,
          meta.playerId,
          String(msg.cardId || ''),
          msg.chosenColor as UnoColor | undefined,
        );
        if (res.error) sendJson(ws, { type: 'uno:error', error: res.error });
      } else if (type === 'uno:draw' && meta.unoRoom) {
        const res = unoEngine.drawCard(meta.unoRoom, meta.playerId);
        if (res.error) sendJson(ws, { type: 'uno:error', error: res.error });
      } else if (type === 'uno:pass' && meta.unoRoom) {
        const res = unoEngine.passTurn(meta.unoRoom, meta.playerId);
        if (res.error) sendJson(ws, { type: 'uno:error', error: res.error });
      } else if (type === 'uno:callUno' && meta.unoRoom) {
        unoEngine.callUno(meta.unoRoom, meta.playerId);
      }

      // --- MAFIA EVENTS (COMPLETELY INDEPENDENT) ---
      else if (type === 'mafia:create') {
        if (!meta.playerId) return;
        const room = mafiaEngine.createRoom(playerIdentity, Boolean(msg.isPrivate), Number(msg.botCount || 0));
        meta.mafiaRoom = room.code;
        if (msg.autoStart) {
          mafiaEngine.startGame(room.code, meta.playerId, true);
        } else {
          sendJson(ws, { type: 'mafia:state', state: mafiaEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'mafia:join') {
        if (!meta.playerId) return;
        const res = mafiaEngine.joinRoom(String(msg.code || ''), playerIdentity);
        if ('error' in res) {
          sendJson(ws, { type: 'mafia:error', error: res.error });
        } else {
          meta.mafiaRoom = res.code;
          sendJson(ws, { type: 'mafia:state', state: mafiaEngine.getClientState(res, meta.playerId) });
        }
      } else if (type === 'mafia:leave' && meta.mafiaRoom) {
        mafiaEngine.leaveRoom(meta.mafiaRoom, meta.playerId);
        meta.mafiaRoom = null;
        sendJson(ws, { type: 'mafia:left' });
      } else if (type === 'mafia:addBot' && meta.mafiaRoom) {
        mafiaEngine.addBot(meta.mafiaRoom, meta.playerId);
      } else if (type === 'mafia:removeBot' && meta.mafiaRoom) {
        mafiaEngine.removeBot(meta.mafiaRoom, meta.playerId, String(msg.botId || ''));
      } else if (type === 'mafia:start' && meta.mafiaRoom) {
        const res = mafiaEngine.startGame(meta.mafiaRoom, meta.playerId, msg.allowFillBots !== false);
        if (res.error) sendJson(ws, { type: 'mafia:error', error: res.error });
      } else if (type === 'mafia:syncStart') {
        const code = String(msg.code || '').toUpperCase();
        const sessionId = typeof msg.sessionId === 'string' && msg.sessionId ? msg.sessionId.slice(0, 64) : undefined;
        const roster = Array.isArray(msg.roster)
          ? (msg.roster as { id: string; name: string; avatarId: string; isBot?: boolean }[])
          : [];
        const roleAssignments =
          msg.roleAssignments && typeof msg.roleAssignments === 'object'
            ? (msg.roleAssignments as Record<string, import('./src/types/mafia.ts').MafiaRole>)
            : undefined;
        if (!code || !meta.playerId) return;
        const inRoster = roster.some((r) => r.id === meta.playerId && !r.isBot);
        if (roster.length > 0 && !inRoster) {
          sendJson(ws, { type: 'mafia:error', error: 'NOT_IN_ROOM' });
          return;
        }
        const hostId = String(msg.hostId || meta.playerId);
        const { room, alreadyStartedSession } = mafiaEngine.syncRoomFromFirestore({
          code,
          sessionId,
          hostId,
          isPrivate: Boolean(msg.isPrivate),
          maxPlayers: Number(msg.maxPlayers || 8),
          roster,
          roleAssignments: meta.playerId === hostId ? roleAssignments : undefined,
        });
        meta.mafiaRoom = room.code;
        // Start authoritative match strictly ONCE when the host provides roleAssignments (never let a guest deal conflicting random roles before host arrives)
        const hasHostRoles = Boolean(meta.playerId === hostId && roleAssignments && Object.keys(roleAssignments).length >= roster.length);
        if (!alreadyStartedSession && room.phase === 'lobby' && (hasHostRoles || (!sessionId && room.hostId === meta.playerId))) {
          const res = mafiaEngine.startGame(room.code, meta.playerId, false, {
            bypassHostCheck: false,
            roleAssignments: hasHostRoles ? roleAssignments : undefined,
          });
          if (res.error) sendJson(ws, { type: 'mafia:error', error: res.error });
        } else {
          sendJson(ws, { type: 'mafia:state', state: mafiaEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'mafia:attach') {
        const code = String(msg.code || '').toUpperCase();
        const room = mafiaEngine.rooms.get(code);
        if (room) {
          meta.mafiaRoom = room.code;
          const p = room.players.find((x) => x.id === meta.playerId);
          if (p) p.connected = true;
          sendJson(ws, { type: 'mafia:state', state: mafiaEngine.getClientState(room, meta.playerId) });
        }
      } else if (type === 'mafia:advance' && meta.mafiaRoom) {
        mafiaEngine.advancePhaseNow(meta.mafiaRoom, meta.playerId);
      } else if (type === 'mafia:nightAction' && meta.mafiaRoom) {
        const res = mafiaEngine.submitNightAction(meta.mafiaRoom, meta.playerId, String(msg.targetId || ''));
        if (res.error) sendJson(ws, { type: 'mafia:error', error: res.error });
      } else if (type === 'mafia:vote' && meta.mafiaRoom) {
        const res = mafiaEngine.submitVote(meta.mafiaRoom, meta.playerId, String(msg.targetId || 'skip'));
        if (res.error) sendJson(ws, { type: 'mafia:error', error: res.error });
      } else if (type === 'mafia:chat' && meta.mafiaRoom) {
        mafiaEngine.sendChat(
          meta.mafiaRoom,
          meta.playerId,
          String(msg.text || ''),
          msg.channel === 'mafia' ? 'mafia' : 'public',
        );
      }

      // --- LIVE AUDIO CHAT (WebRTC Signaling, strictly room-scoped) ---
      else if (type === 'voice:join') {
        const channel = String(msg.channel || '').slice(0, 64);
        if (!channel || !meta.playerId) return;
        if (meta.voiceChannel && meta.voiceChannel !== channel) {
          leaveVoiceChannel(meta);
        }
        meta.voiceChannel = channel;
        meta.voiceMuted = Boolean(msg.muted);
        meta.voiceSpeaking = false;
        if (!voiceChannels.has(channel)) voiceChannels.set(channel, new Set());
        voiceChannels.get(channel)!.add(meta);
        broadcastVoicePeers(channel);
      } else if (type === 'voice:leave') {
        leaveVoiceChannel(meta);
      } else if (type === 'voice:state' && meta.voiceChannel) {
        meta.voiceMuted = Boolean(msg.muted);
        meta.voiceSpeaking = Boolean(msg.speaking) && !meta.voiceMuted;
        broadcastVoicePeers(meta.voiceChannel);
      } else if (
        (type === 'voice:offer' || type === 'voice:answer' || type === 'voice:ice') &&
        meta.voiceChannel
      ) {
        const targetId = String(msg.toPlayerId || '');
        const members = voiceChannels.get(meta.voiceChannel);
        if (!members || !targetId) return;
        for (const peer of members) {
          if (peer.playerId === targetId) {
            sendJson(peer.ws, {
              type,
              channel: meta.voiceChannel,
              fromPlayerId: meta.playerId,
              sdp: msg.sdp,
              candidate: msg.candidate,
            });
            break;
          }
        }
      }
    });

    ws.on('close', () => {
      leaveVoiceChannel(meta);
      clients.delete(meta);
      if (meta.playerId) {
        unoEngine.handleDisconnect(meta.playerId);
        mafiaEngine.handleDisconnect(meta.playerId);
      }
    });
  });

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`UNO & MAFIA server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
