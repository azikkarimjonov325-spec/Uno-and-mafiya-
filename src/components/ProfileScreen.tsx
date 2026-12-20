import React, { useEffect, useState } from 'react';
import { Check, LogOut } from 'lucide-react';
import { AVATAR_OPTIONS, type Language, type MatchRecord, type PlayerIdentity, type PlayerProfileStats } from '../types/hub';
import { translate } from '../i18n/translations';
import { AvatarBadge } from './AvatarBadge';

interface ProfileScreenProps {
  lang: Language;
  identity: PlayerIdentity;
  stats: PlayerProfileStats | null;
  matches: MatchRecord[];
  onSaveProfile: (name: string, avatarId: string) => Promise<void>;
  onSignIn: () => void;
  onSignOut: () => void;
  signingIn: boolean;
}

export function ProfileScreen({
  lang,
  identity,
  stats,
  matches,
  onSaveProfile,
  onSignIn,
  onSignOut,
  signingIn,
}: ProfileScreenProps) {
  const t = (key: string) => translate(lang, key);
  const [name, setName] = useState(identity.name);
  const [avatarId, setAvatarId] = useState(identity.avatarId);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(identity.name);
    setAvatarId(identity.avatarId);
  }, [identity.name, identity.avatarId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim().slice(0, 24);
    if (!cleaned) return;
    setSaving(true);
    try {
      await onSaveProfile(cleaned, avatarId);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const totalGames = (stats?.unoGames || 0) + (stats?.mafiaGames || 0);
  const totalWins = (stats?.unoWins || 0) + (stats?.mafiaWins || 0);
  const winRate = totalGames > 0 ? Math.round((totalWins / totalGames) * 100) : 0;

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-24 md:pb-16 space-y-10">
      <div className="space-y-2">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F0FA]">
          {t('profile.title')}
        </h1>
        <p className="text-sm sm:text-base text-[#BFB5D1]">{t('profile.subtitle')}</p>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-white/[0.08] py-6">
        <div>
          <p className="text-xs text-[#9F93B5]">{t('home.coins')}</p>
          <p className="font-mono text-2xl font-semibold text-[#F2CE5B] tabular-nums mt-1">
            {stats?.coins ?? 250}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#9F93B5]">{t('profile.statsUno')}</p>
          <p className="font-mono text-2xl font-semibold text-[#F4F0FA] tabular-nums mt-1">
            {stats?.unoWins ?? 0} / {stats?.unoGames ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#9F93B5]">{t('profile.statsMafia')}</p>
          <p className="font-mono text-2xl font-semibold text-[#F4F0FA] tabular-nums mt-1">
            {stats?.mafiaWins ?? 0} / {stats?.mafiaGames ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#9F93B5]">{t('profile.winRate')}</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums mt-1">
            {winRate}%
          </p>
        </div>
      </div>

      {/* Profile Editor */}
      <form onSubmit={handleSubmit} className="space-y-6 bg-[#150E22] border border-white/10 rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <AvatarBadge avatarId={avatarId} size="lg" />
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-[#F4F0FA] truncate">
              {identity.name}
            </h2>
            <p className="text-xs text-[#A599BC]">
              {identity.isGuest ? t('auth.guest') : t('auth.signedIn')}
              {identity.email ? ` · ${identity.email}` : ''}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="displayNameInput" className="block text-sm font-medium text-[#DED7EB]">
            {t('profile.displayName')}
          </label>
          <input
            id="displayNameInput"
            type="text"
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-11 px-4 rounded-xl bg-[#0F0A19] border border-white/15 text-[#F4F0FA] placeholder-[#7B6F92] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div className="space-y-2.5">
          <span className="block text-sm font-medium text-[#DED7EB]">{t('profile.avatar')}</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {AVATAR_OPTIONS.map((opt) => {
              const selected = avatarId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvatarId(opt.id)}
                  className={`flex flex-col items-center gap-2 p-3 rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#24193A] border-[#D4AF37]'
                      : 'bg-[#0F0A19] border-white/10 hover:border-white/25'
                  }`}
                >
                  <AvatarBadge avatarId={opt.id} size="md" />
                  <span className="text-xs text-[#D1C8E0]">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2">
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="h-11 px-6 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {t('profile.save')}
          </button>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-sm text-emerald-400">
              <Check size={16} />
              {t('profile.saved')}
            </span>
          )}
        </div>
      </form>

      {/* Firebase Auth Account Card */}
      <section className="bg-[#150E22] border border-white/10 rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-lg font-semibold text-[#F4F0FA]">
            {t('profile.account')}
          </h3>
          <p className="text-sm text-[#B7ACCB]">
            {identity.isGuest ? t('profile.guestHint') : identity.email || t('auth.signedIn')}
          </p>
        </div>
        {identity.isGuest ? (
          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="h-11 px-5 rounded-xl bg-[#F4F0FA] hover:bg-white text-[#110B1B] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('auth.signInGoogle')}
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignOut}
            className="h-11 px-5 rounded-xl bg-[#24193A] hover:bg-[#2E2049] border border-white/15 text-[#F4F0FA] font-medium text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut size={16} />
            {t('auth.signOut')}
          </button>
        )}
      </section>

      {/* Match History */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-[#F4F0FA]">
          {t('profile.matchesTitle')}
        </h2>
        {matches.length === 0 ? (
          <p className="text-sm text-[#9F93B5]">{t('home.noMatches')}</p>
        ) : (
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {matches.map((m) => (
              <div key={m.id} className="py-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-display font-semibold uppercase text-[#F4F0FA]">
                    {m.gameType}
                  </span>
                  <span className="text-[#786D8E]" aria-hidden="true">·</span>
                  <span className={m.outcome === 'win' ? 'text-emerald-400' : 'text-rose-400'}>
                    {m.outcome === 'win' ? t('home.win') : t('home.loss')}
                  </span>
                  <span className="text-[#786D8E]" aria-hidden="true">·</span>
                  <span className="text-[#BDB3CE]">{m.roleOrNote}</span>
                </div>
                <span className="font-mono text-xs text-[#A599BC] tabular-nums">
                  {new Date(m.createdAtIso).toLocaleDateString()} · +{m.score} pts
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
