import React, { useState } from 'react';
import { ArrowRight, Globe, Layers, Moon, ShieldCheck, Users } from 'lucide-react';
import type { Language, MatchRecord, PlayerProfileStats } from '../types/hub';
import { LANGUAGE_LABELS, translate } from '../i18n/translations';

interface HomeScreenProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onLaunchUno: (mode: 'bots' | 'rooms') => void;
  onLaunchMafia: (mode: 'bots' | 'rooms') => void;
  stats: PlayerProfileStats | null;
  matches: MatchRecord[];
}

import unoHeroImg from '../assets/images/uno_card_hero_1797759627366.jpg';
import mafiaHeroImg from '../assets/images/mafia_noir_hero_1797759626387.jpg';

const UNO_HERO_IMG = unoHeroImg;
const MAFIA_HERO_IMG = mafiaHeroImg;

export function HomeScreen({
  lang,
  onChangeLang,
  onLaunchUno,
  onLaunchMafia,
  stats,
  matches,
}: HomeScreenProps) {
  const t = (key: string) => translate(lang, key);
  const [unoImgErr, setUnoImgErr] = useState(false);
  const [mafiaImgErr, setMafiaImgErr] = useState(false);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-24 md:pb-16 space-y-12">
      {/* Compact Hero Title + Inline Language Selector */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#F4F0FA] text-balance">
            {t('home.heroTitle')}
          </h1>
          <p className="text-base sm:text-lg text-[#BFB5D1] leading-relaxed">
            {t('home.heroSub')}
          </p>
        </div>

        {/* Interactive Language Segmented Control */}
        <div
          role="group"
          aria-label={t('settings.language')}
          className="inline-flex items-center p-1 rounded-xl bg-[#160F24] border border-white/10 self-start lg:self-auto"
        >
          {(['uz', 'ru', 'en'] as Language[]).map((code) => {
            const active = lang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onChangeLang(code)}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#D4AF37] text-[#110B1B]'
                    : 'text-[#BDB3CE] hover:text-[#F4F0FA]'
                }`}
              >
                {LANGUAGE_LABELS[code]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Two Large Completely Separate Game Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-stretch">
        {/* UNO Game Card */}
        <article className="group relative flex flex-col overflow-hidden rounded-2xl bg-[#150E22] border border-rose-500/25 uno-glow-hover">
          <div className="relative h-64 sm:h-72 lg:h-80 w-full overflow-hidden bg-gradient-to-br from-[#2B0C18] via-[#1A1332] to-[#0E2B22]">
            {!unoImgErr ? (
              <img
                src={UNO_HERO_IMG}
                alt="UNO colorful fanned playing cards"
                referrerPolicy="no-referrer"
                onError={() => setUnoImgErr(true)}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Layers size={64} className="text-[#F2CE5B]/60" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#150E22] via-[#150E22]/35 to-transparent" />
          </div>

          <div className="flex flex-col flex-1 justify-between p-6 sm:p-8 pt-4 gap-6">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-[#F2CE5B] tracking-wide">
                {t('home.unoTag')}
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F0FA]">
                UNO
              </h2>
              <p className="text-sm sm:text-base text-[#C4BAD6] leading-relaxed">
                {t('home.unoDesc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onLaunchUno('bots')}
                className="flex-1 min-w-[160px] h-12 px-5 rounded-xl bg-gradient-to-r from-[#E11D48] via-[#F59E0B] to-[#E11D48] bg-[length:200%_100%] hover:bg-right text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>{t('home.unoPlayBots')}</span>
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => onLaunchUno('rooms')}
                className="flex-1 min-w-[150px] h-12 px-5 rounded-xl bg-[#211734] hover:bg-[#2B1E42] border border-white/15 text-[#F4F0FA] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users size={16} className="text-[#F2CE5B]" />
                <span>{t('home.unoRooms')}</span>
              </button>
            </div>
          </div>
        </article>

        {/* MAFIA Game Card */}
        <article className="group relative flex flex-col overflow-hidden rounded-2xl bg-[#130D20] border border-violet-500/25 mafia-glow-hover">
          <div className="relative h-64 sm:h-72 lg:h-80 w-full overflow-hidden bg-gradient-to-br from-[#190F2E] via-[#100B1C] to-[#27111F]">
            {!mafiaImgErr ? (
              <img
                src={MAFIA_HERO_IMG}
                alt="MAFIA noir Venetian mask over midnight plaza"
                referrerPolicy="no-referrer"
                onError={() => setMafiaImgErr(true)}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Moon size={64} className="text-violet-300/60" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#130D20] via-[#130D20]/35 to-transparent" />
          </div>

          <div className="flex flex-col flex-1 justify-between p-6 sm:p-8 pt-4 gap-6">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-[#F2CE5B] tracking-wide">
                {t('home.mafiaTag')}
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F0FA]">
                MAFIA
              </h2>
              <p className="text-sm sm:text-base text-[#C4BAD6] leading-relaxed">
                {t('home.mafiaDesc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onLaunchMafia('bots')}
                className="flex-1 min-w-[160px] h-12 px-5 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t('home.mafiaPlayBots')}</span>
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => onLaunchMafia('rooms')}
                className="flex-1 min-w-[150px] h-12 px-5 rounded-xl bg-[#201633] hover:bg-[#2A1D42] border border-white/15 text-[#F4F0FA] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users size={16} className="text-violet-300" />
                <span>{t('home.mafiaRooms')}</span>
              </button>
            </div>
          </div>
        </article>
      </section>

      {/* Quiet Editorial 3-Column Platform Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-white/[0.08] pt-8">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#F2CE5B]">
            <ShieldCheck size={18} />
            <h3 className="font-display font-semibold text-base text-[#F4F0FA]">
              {t('home.independentNote')}
            </h3>
          </div>
          <p className="text-sm text-[#B7ACCB] leading-relaxed">
            {t('home.independentDesc')}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#F2CE5B]">
            <Users size={18} />
            <h3 className="font-display font-semibold text-base text-[#F4F0FA]">
              {t('home.onlineNote')}
            </h3>
          </div>
          <p className="text-sm text-[#B7ACCB] leading-relaxed">
            {t('home.onlineDesc')}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#F2CE5B]">
            <Globe size={18} />
            <h3 className="font-display font-semibold text-base text-[#F4F0FA]">
              {t('home.langNote')}
            </h3>
          </div>
          <p className="text-sm text-[#B7ACCB] leading-relaxed">
            {t('home.langDesc')}
          </p>
        </div>
      </section>

      {/* Player Quick Stats + Recent Match History (Zero-pill clean rows) */}
      {(stats || matches.length > 0) && (
        <section className="border-t border-white/[0.08] pt-8 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="font-display text-xl font-semibold text-[#F4F0FA]">
              {t('home.recentMatches')}
            </h2>
            {stats && (
              <div className="flex items-center gap-4 text-sm text-[#C4BAD6] tabular-nums">
                <span>
                  {t('home.coins')}: <strong className="text-[#F2CE5B]">{stats.coins}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('home.unoRecord')}: <strong className="text-[#F4F0FA]">{stats.unoWins}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('home.mafiaRecord')}: <strong className="text-[#F4F0FA]">{stats.mafiaWins}</strong>
                </span>
              </div>
            )}
          </div>

          {matches.length === 0 ? (
            <p className="text-sm text-[#9F93B5]">{t('home.noMatches')}</p>
          ) : (
            <div className="divide-y divide-white/[0.07] border-t border-b border-white/[0.07]">
              {matches.slice(0, 5).map((m) => (
                <div
                  key={m.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-display font-semibold uppercase tracking-wide text-[#F4F0FA]">
                      {m.gameType}
                    </span>
                    <span className="text-[#786D8E]" aria-hidden="true">·</span>
                    <span className={m.outcome === 'win' ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                      {m.outcome === 'win' ? t('home.win') : t('home.loss')}
                    </span>
                    <span className="text-[#786D8E]" aria-hidden="true">·</span>
                    <span className="text-[#BDB3CE]">{m.roleOrNote}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#A599BC] tabular-nums font-mono">
                    <span>{m.mode === 'online' ? t('common.public') : t('common.bot')}</span>
                    <span aria-hidden="true">/</span>
                    <span>{m.score > 0 ? `+${m.score}` : '0'} pts</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
