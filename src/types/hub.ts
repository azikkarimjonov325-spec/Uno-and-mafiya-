export type Language = 'en' | 'ru' | 'uz';

export type HubView = 'home' | 'uno' | 'mafia' | 'profile' | 'settings';

export type GameType = 'uno' | 'mafia';

export interface PlayerIdentity {
  id: string;
  name: string;
  avatarId: string;
  isGuest: boolean;
  email?: string | null;
  photoURL?: string | null;
}

export interface PlayerProfileStats {
  userId: string;
  displayName: string;
  avatarId: string;
  preferredLanguage: Language;
  coins: number;
  unoWins: number;
  unoGames: number;
  mafiaWins: number;
  mafiaGames: number;
  updatedAt?: unknown;
  createdAt?: unknown;
}

export interface MatchRecord {
  id: string;
  userId: string;
  gameType: GameType;
  mode: 'bots' | 'online';
  outcome: 'win' | 'loss';
  score: number;
  playersCount: number;
  roleOrNote: string;
  createdAt?: unknown;
  createdAtIso: string;
}

export interface AppSettings {
  language: Language;
  soundEnabled: boolean;
  botSpeechEnabled: boolean;
  compactMobileCards: boolean;
  autoScrollChat: boolean;
}

export interface AvatarOption {
  id: string;
  label: string;
  accent: string;
  bg: string;
  initials: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'crown', label: 'Crown', accent: '#F2CE5B', bg: '#2A1D08', initials: 'CR' },
  { id: 'spade', label: 'Spade', accent: '#A78BFA', bg: '#1E1436', initials: 'SP' },
  { id: 'rose', label: 'Rose', accent: '#FB7185', bg: '#30111D', initials: 'RS' },
  { id: 'emerald', label: 'Emerald', accent: '#34D399', bg: '#0B2920', initials: 'EM' },
  { id: 'azure', label: 'Azure', accent: '#60A5FA', bg: '#0F223D', initials: 'AZ' },
  { id: 'amber', label: 'Amber', accent: '#FBBF24', bg: '#2E1F09', initials: 'AM' },
];
