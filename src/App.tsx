import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  ensureUserDocuments,
  fetchUserMatches,
  recordMatchAndStats,
  signInWithGoogle,
  signOutUser,
  testConnection,
  updateProfileFields,
  updateUserSettings,
} from './lib/firebase';
import { getYandexLanguage, initYandexSdk } from './services/yandexGames';
import { setSoundMuted } from './services/soundEffects';
import { setBotSpeechEnabled } from './services/botSpeech';
import type {
  AppSettings,
  HubView,
  Language,
  MatchRecord,
  PlayerIdentity,
  PlayerProfileStats,
} from './types/hub';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HubHeader } from './components/HubHeader';
import { HomeScreen } from './components/HomeScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { UnoGame } from './games/uno/UnoGame';
import { MafiaGame } from './games/mafia/MafiaGame';

const LOCAL_SETTINGS_KEY = 'uno_mafia_settings_v1';
const LOCAL_GUEST_KEY = 'uno_mafia_guest_v1';
const LOCAL_MATCHES_KEY = 'uno_mafia_local_matches_v1';

function loadLocalSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        language: parsed.language === 'ru' || parsed.language === 'uz' ? parsed.language : 'en',
        soundEnabled: parsed.soundEnabled !== false,
        botSpeechEnabled: parsed.botSpeechEnabled !== false,
        compactMobileCards: Boolean(parsed.compactMobileCards),
        autoScrollChat: parsed.autoScrollChat !== false,
      };
    }
  } catch {
    // Ignore storage error
  }
  return {
    language: 'en',
    soundEnabled: true,
    botSpeechEnabled: true,
    compactMobileCards: false,
    autoScrollChat: true,
  };
}

function loadGuestIdentity(): PlayerIdentity {
  try {
    const raw = localStorage.getItem(LOCAL_GUEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PlayerIdentity;
      if (parsed.id && parsed.name) return { ...parsed, isGuest: true };
    }
  } catch {
    // Ignore storage error
  }
  const id = `guest_${Math.random().toString(36).slice(2, 10)}`;
  const created: PlayerIdentity = {
    id,
    name: `Player ${Math.floor(100 + Math.random() * 900)}`,
    avatarId: 'crown',
    isGuest: true,
  };
  try {
    localStorage.setItem(LOCAL_GUEST_KEY, JSON.stringify(created));
  } catch {
    // Ignore storage error
  }
  return created;
}

function loadLocalMatches(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_MATCHES_KEY);
    if (raw) return JSON.parse(raw) as MatchRecord[];
  } catch {
    // Ignore storage error
  }
  return [];
}

function HubApp() {
  const [view, setView] = useState<HubView>('home');
  const [unoLaunchMode, setUnoLaunchMode] = useState<'bots' | 'rooms' | null>(null);
  const [mafiaLaunchMode, setMafiaLaunchMode] = useState<'bots' | 'rooms' | null>(null);
  const [settings, setSettings] = useState<AppSettings>(loadLocalSettings);
  const [guestIdentity, setGuestIdentity] = useState<PlayerIdentity>(loadGuestIdentity);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profileStats, setProfileStats] = useState<PlayerProfileStats | null>(null);
  const [matches, setMatches] = useState<MatchRecord[]>(loadLocalMatches);
  const [signingIn, setSigningIn] = useState(false);
  const [yandexReady, setYandexReady] = useState(false);

  // Active identity combines Firebase Auth when signed in or Guest identity
  const identity: PlayerIdentity = firebaseUser
    ? {
        id: firebaseUser.uid,
        name: profileStats?.displayName || firebaseUser.displayName || guestIdentity.name,
        avatarId: profileStats?.avatarId || guestIdentity.avatarId,
        isGuest: false,
        email: firebaseUser.email,
        photoURL: firebaseUser.photoURL,
      }
    : guestIdentity;

  // Boot: test Firestore connection + init Yandex Games SDK
  useEffect(() => {
    testConnection().catch(() => undefined);
    initYandexSdk().then((ready) => {
      setYandexReady(ready);
      const yLang = getYandexLanguage();
      if (yLang) {
        setSettings((prev) => {
          const next = { ...prev, language: yLang };
          localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(next));
          return next;
        });
      }
    });
  }, []);

  // Sync sound mute flag & bot speech flag
  useEffect(() => {
    setSoundMuted(!settings.soundEnabled);
    setBotSpeechEnabled(settings.botSpeechEnabled);
  }, [settings.soundEnabled, settings.botSpeechEnabled]);

  // Listen to Firebase Auth state and hydrate Firestore profile + matches
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const stats = await ensureUserDocuments(user, {
            displayName: guestIdentity.name,
            avatarId: guestIdentity.avatarId,
            settings,
          });
          setProfileStats(stats);
          if (stats.preferredLanguage) {
            setSettings((prev) => {
              const next = { ...prev, language: stats.preferredLanguage };
              localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(next));
              return next;
            });
          }
          const history = await fetchUserMatches(user.uid);
          setMatches(history);
        } catch (err) {
          console.error('Failed to load user profile:', err);
        }
      } else {
        setProfileStats(null);
        setMatches(loadLocalMatches());
      }
    });
    return unsub;
  }, []);

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      if (firebaseUser) {
        updateUserSettings(firebaseUser.uid, next).catch(() => undefined);
        if (patch.language) {
          updateProfileFields(firebaseUser.uid, { preferredLanguage: patch.language }).catch(() => undefined);
        }
      }
      return next;
    });
  };

  const handleChangeLang = (language: Language) => {
    handleUpdateSettings({ language });
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign in failed:', err);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleSaveProfile = async (name: string, avatarId: string) => {
    if (firebaseUser) {
      await updateProfileFields(firebaseUser.uid, { displayName: name, avatarId });
      setProfileStats((prev) => (prev ? { ...prev, displayName: name, avatarId } : prev));
    } else {
      const next: PlayerIdentity = { ...guestIdentity, name, avatarId };
      setGuestIdentity(next);
      try {
        localStorage.setItem(LOCAL_GUEST_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
    }
  };

  const handleMatchFinished = async (result: {
    gameType: 'uno' | 'mafia';
    mode: 'bots' | 'online';
    outcome: 'win' | 'loss';
    score: number;
    playersCount: number;
    roleOrNote: string;
  }) => {
    const newEntry: MatchRecord = {
      id: `local_${Date.now()}`,
      userId: identity.id,
      ...result,
      createdAtIso: new Date().toISOString(),
    };
    setMatches((prev) => {
      const updated = [newEntry, ...prev].slice(0, 20);
      if (!firebaseUser) {
        try {
          localStorage.setItem(LOCAL_MATCHES_KEY, JSON.stringify(updated));
        } catch {
          // Ignore storage error
        }
      }
      return updated;
    });

    if (firebaseUser && profileStats) {
      try {
        const updatedStats = await recordMatchAndStats(firebaseUser.uid, profileStats, result);
        setProfileStats(updatedStats);
      } catch (err) {
        console.error('Failed to record match:', err);
      }
    }
  };

  const handleNavigate = (target: HubView) => {
    if (target !== 'uno') setUnoLaunchMode(null);
    if (target !== 'mafia') setMafiaLaunchMode(null);
    setView(target);
  };

  return (
    <div className="min-h-screen hub-backdrop text-[#F4F0FA] flex flex-col">
      <HubHeader
        view={view}
        onNavigate={handleNavigate}
        lang={settings.language}
        identity={identity}
        onSignIn={handleSignIn}
        signingIn={signingIn}
      />

      <div className="flex-1">
        {view === 'home' && (
          <HomeScreen
            lang={settings.language}
            onChangeLang={handleChangeLang}
            onLaunchUno={(mode) => {
              setUnoLaunchMode(mode);
              setView('uno');
            }}
            onLaunchMafia={(mode) => {
              setMafiaLaunchMode(mode);
              setView('mafia');
            }}
            stats={profileStats}
            matches={matches}
          />
        )}

        {view === 'uno' && (
          <UnoGame
            lang={settings.language}
            identity={identity}
            settings={settings}
            initialMode={unoLaunchMode}
            signingIn={signingIn}
            onSignIn={handleSignIn}
            onToggleBotSpeech={() => handleUpdateSettings({ botSpeechEnabled: !settings.botSpeechEnabled })}
            onExitHub={() => handleNavigate('home')}
            onMatchFinished={handleMatchFinished}
          />
        )}

        {view === 'mafia' && (
          <MafiaGame
            lang={settings.language}
            identity={identity}
            settings={settings}
            initialMode={mafiaLaunchMode}
            signingIn={signingIn}
            onSignIn={handleSignIn}
            onToggleBotSpeech={() => handleUpdateSettings({ botSpeechEnabled: !settings.botSpeechEnabled })}
            onExitHub={() => handleNavigate('home')}
            onMatchFinished={handleMatchFinished}
          />
        )}

        {view === 'profile' && (
          <ProfileScreen
            lang={settings.language}
            identity={identity}
            stats={profileStats}
            matches={matches}
            onSaveProfile={handleSaveProfile}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            signingIn={signingIn}
          />
        )}

        {view === 'settings' && (
          <SettingsScreen
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            yandexReady={yandexReady}
          />
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HubApp />
    </ErrorBoundary>
  );
}
