export type UnoColor = 'red' | 'blue' | 'green' | 'yellow';
export type UnoCardColor = UnoColor | 'wild';
export type UnoCardValue =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'skip' | 'reverse' | 'draw2'
  | 'wild' | 'wild4';

export interface UnoCard {
  id: string;
  color: UnoCardColor;
  value: UnoCardValue;
}

export interface UnoPlayerPublic {
  id: string;
  name: string;
  avatarId: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  cardCount: number;
  calledUno: boolean;
  score: number;
}

export type UnoPhase = 'lobby' | 'playing' | 'finished';

export interface UnoRoomSettings {
  stackDrawCards: boolean;
  maxPlayers: number;
}

export interface UnoLogEntry {
  id: string;
  key: string;
  params?: Record<string, string | number>;
  ts: number;
}

export interface UnoBotSpeech {
  id: string;
  playerId: string;
  playerName: string;
  key: string;
  params?: Record<string, string | number>;
  ts: number;
}

export interface UnoClientState {
  roomCode: string;
  sessionId?: string;
  isPrivate: boolean;
  phase: UnoPhase;
  hostId: string;
  settings: UnoRoomSettings;
  players: UnoPlayerPublic[];
  myHand: UnoCard[];
  myId: string;
  topCard: UnoCard | null;
  activeColor: UnoColor;
  currentTurnId: string | null;
  direction: 1 | -1;
  deckCount: number;
  pendingDrawCount: number;
  mustPassOrPlayDrawnId: string | null;
  unoCatchableId: string | null;
  winnerId: string | null;
  winnerScoreEarned: number;
  roundNumber: number;
  logs: UnoLogEntry[];
  lastBotSpeech: UnoBotSpeech | null;
}
