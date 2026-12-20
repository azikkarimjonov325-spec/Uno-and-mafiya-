export type MafiaRole = 'don' | 'mafia' | 'doctor' | 'detective' | 'citizen';
export type MafiaTeam = 'mafia' | 'town';

export type MafiaPhase =
  | 'lobby'
  | 'role_reveal'
  | 'night'
  | 'morning'
  | 'day_discussion'
  | 'day_voting'
  | 'elimination'
  | 'finished';

export interface MafiaPlayerPublic {
  id: string;
  seat: number;
  name: string;
  avatarId: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  alive: boolean;
  hasVoted: boolean;
  actionSubmitted: boolean;
  /** Only populated when player is eliminated, game is finished, or viewer is allowed (teammate mafia). */
  revealedRole: MafiaRole | null;
  votesReceived: number;
}

export interface MafiaChatMessage {
  id: string;
  channel: 'public' | 'mafia' | 'system';
  senderId: string;
  senderName: string;
  text: string;
  key?: string;
  params?: Record<string, string | number>;
  ts: number;
}

export interface MafiaInspectionRecord {
  targetId: string;
  targetName: string;
  isMafia: boolean;
  isDetective?: boolean;
  nightNumber: number;
}

export interface MafiaRoomSettings {
  maxPlayers: number;
  nightDurationSec: number;
  dayDurationSec: number;
  voteDurationSec: number;
}

export interface MafiaMorningReport {
  killedPlayerId: string | null;
  killedPlayerName: string | null;
  killedRole: MafiaRole | null;
  savedByDoctor: boolean;
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  eliminatedRole: MafiaRole | null;
  wasTie: boolean;
  wasSkipped: boolean;
}

export interface MafiaClientState {
  roomCode: string;
  sessionId?: string;
  isPrivate: boolean;
  phase: MafiaPhase;
  hostId: string;
  dayNumber: number;
  phaseEndsAt: number;
  settings: MafiaRoomSettings;
  players: MafiaPlayerPublic[];
  myId: string;
  myRole: MafiaRole | null;
  myTeam: MafiaTeam | null;
  myNightTargetId: string | null;
  myVoteTargetId: string | null;
  lastDoctorSavedId: string | null;
  mafiaNightProposals: Record<string, string>;
  inspections: MafiaInspectionRecord[];
  chat: MafiaChatMessage[];
  lastReport: MafiaMorningReport | null;
  winnerTeam: MafiaTeam | null;
  roleCounts: Record<MafiaRole, number>;
}
