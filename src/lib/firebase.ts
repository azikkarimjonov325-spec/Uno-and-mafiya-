import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AppSettings, Language, MatchRecord, PlayerProfileStats } from '../types/hub';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle(): Promise<User> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

const ALLOWED_AVATARS = new Set(['crown', 'spade', 'rose', 'emerald', 'azure', 'amber']);
const ALLOWED_LANGS = new Set<Language>(['en', 'ru', 'uz']);

function sanitizeDisplayName(raw: string): string {
  const trimmed = raw.trim().slice(0, 24);
  return trimmed.length > 0 ? trimmed : 'Player';
}

function sanitizeAvatar(raw: string): string {
  return ALLOWED_AVATARS.has(raw) ? raw : 'crown';
}

function sanitizeLang(raw: string): Language {
  return ALLOWED_LANGS.has(raw as Language) ? (raw as Language) : 'en';
}

export async function ensureUserDocuments(
  user: User,
  defaults: { displayName: string; avatarId: string; settings: AppSettings },
): Promise<PlayerProfileStats> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const profilePath = `profiles/${uid}`;

  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        userId: uid,
        email: (user.email || '').slice(0, 200),
        preferredLanguage: sanitizeLang(defaults.settings.language),
        soundEnabled: Boolean(defaults.settings.soundEnabled),
        compactMobileCards: Boolean(defaults.settings.compactMobileCards),
        autoScrollChat: Boolean(defaults.settings.autoScrollChat),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  try {
    const profileRef = doc(db, 'profiles', uid);
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      return snap.data() as PlayerProfileStats;
    }
    const fresh: PlayerProfileStats = {
      userId: uid,
      displayName: sanitizeDisplayName(user.displayName || defaults.displayName),
      avatarId: sanitizeAvatar(defaults.avatarId),
      preferredLanguage: sanitizeLang(defaults.settings.language),
      coins: 250,
      unoWins: 0,
      unoGames: 0,
      mafiaWins: 0,
      mafiaGames: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(profileRef, fresh);
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function updateProfileFields(
  uid: string,
  patch: { displayName?: string; avatarId?: string; preferredLanguage?: Language },
): Promise<void> {
  const profilePath = `profiles/${uid}`;
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.displayName !== undefined) data.displayName = sanitizeDisplayName(patch.displayName);
  if (patch.avatarId !== undefined) data.avatarId = sanitizeAvatar(patch.avatarId);
  if (patch.preferredLanguage !== undefined) data.preferredLanguage = sanitizeLang(patch.preferredLanguage);
  try {
    await updateDoc(doc(db, 'profiles', uid), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function updateUserSettings(uid: string, settings: AppSettings): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredLanguage: sanitizeLang(settings.language),
      soundEnabled: Boolean(settings.soundEnabled),
      compactMobileCards: Boolean(settings.compactMobileCards),
      autoScrollChat: Boolean(settings.autoScrollChat),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function recordMatchAndStats(
  uid: string,
  current: PlayerProfileStats,
  record: {
    gameType: 'uno' | 'mafia';
    mode: 'bots' | 'online';
    outcome: 'win' | 'loss';
    score: number;
    playersCount: number;
    roleOrNote: string;
  },
): Promise<PlayerProfileStats> {
  const safeScore = Math.max(0, Math.min(99999, Math.floor(record.score)));
  const safePlayers = Math.max(2, Math.min(12, Math.floor(record.playersCount)));
  const safeNote = record.roleOrNote.slice(0, 48);
  const createdAtIso = new Date().toISOString();

  const matchesPath = 'matches';
  try {
    await addDoc(collection(db, matchesPath), {
      userId: uid,
      gameType: record.gameType,
      mode: record.mode,
      outcome: record.outcome,
      score: safeScore,
      playersCount: safePlayers,
      roleOrNote: safeNote,
      createdAtIso,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, matchesPath);
  }

  const coinDelta = record.outcome === 'win' ? 50 : 15;
  const nextStats: PlayerProfileStats = {
    ...current,
    coins: current.coins + coinDelta,
    unoWins: current.unoWins + (record.gameType === 'uno' && record.outcome === 'win' ? 1 : 0),
    unoGames: current.unoGames + (record.gameType === 'uno' ? 1 : 0),
    mafiaWins: current.mafiaWins + (record.gameType === 'mafia' && record.outcome === 'win' ? 1 : 0),
    mafiaGames: current.mafiaGames + (record.gameType === 'mafia' ? 1 : 0),
  };

  const profilePath = `profiles/${uid}`;
  try {
    await updateDoc(doc(db, 'profiles', uid), {
      coins: nextStats.coins,
      unoWins: nextStats.unoWins,
      unoGames: nextStats.unoGames,
      mafiaWins: nextStats.mafiaWins,
      mafiaGames: nextStats.mafiaGames,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }

  return nextStats;
}

export async function fetchUserMatches(uid: string): Promise<MatchRecord[]> {
  const path = 'matches';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MatchRecord, 'id'>),
      }))
      .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function registerRoomInDirectory(entry: {
  code: string;
  hostId: string;
  hostName: string;
  gameType: 'uno' | 'mafia';
  isPrivate: boolean;
  maxPlayers: number;
}): Promise<void> {
  const code = entry.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (code.length !== 6) return;
  const path = `rooms/${code}`;
  try {
    await setDoc(doc(db, 'rooms', code), {
      code,
      hostId: entry.hostId,
      hostName: sanitizeDisplayName(entry.hostName),
      gameType: entry.gameType,
      isPrivate: Boolean(entry.isPrivate),
      status: 'lobby',
      maxPlayers: Math.max(2, Math.min(10, Math.floor(entry.maxPlayers))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-fatal directory log; surface structured error for diagnostics
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
