import React from 'react';
import { Globe, Smartphone, Volume2, VolumeX, MessageSquare } from 'lucide-react';
import type { AppSettings, Language } from '../types/hub';
import { LANGUAGE_LABELS, translate } from '../i18n/translations';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  yandexReady: boolean;
}

export function SettingsScreen({
  settings,
  onUpdateSettings,
  yandexReady,
}: SettingsScreenProps) {
  const t = (key: string) => translate(settings.language, key);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-24 md:pb-16 space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F0FA]">
          {t('settings.title')}
        </h1>
        <p className="text-sm sm:text-base text-[#BFB5D1]">{t('settings.subtitle')}</p>
      </div>

      {/* Language Selection */}
      <section className="bg-[#150E22] border border-white/10 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2.5 text-[#F2CE5B]">
          <Globe size={18} />
          <h2 className="font-display text-lg font-semibold text-[#F4F0FA]">
            {t('settings.language')}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(['uz', 'ru', 'en'] as Language[]).map((code) => {
            const active = settings.language === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onUpdateSettings({ language: code })}
                className={`h-12 px-4 rounded-xl border text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#D4AF37] border-[#D4AF37] text-[#110B1B]'
                    : 'bg-[#0F0A19] border-white/10 text-[#DED7EB] hover:border-white/30'
                }`}
              >
                {LANGUAGE_LABELS[code]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Toggles */}
      <section className="bg-[#150E22] border border-white/10 rounded-2xl divide-y divide-white/[0.08]">
        <div className="p-6 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {settings.soundEnabled ? (
              <Volume2 size={20} className="text-[#F2CE5B] mt-0.5 shrink-0" />
            ) : (
              <VolumeX size={20} className="text-[#8E82A6] mt-0.5 shrink-0" />
            )}
            <div>
              <h3 className="font-medium text-[#F4F0FA]">{t('settings.sound')}</h3>
              <p className="text-xs sm:text-sm text-[#AFA3C4] mt-0.5">{t('settings.soundDesc')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.soundEnabled
                ? 'bg-[#D4AF37] text-[#110B1B]'
                : 'bg-[#24193A] text-[#BDB3CE] border border-white/10'
            }`}
          >
            {settings.soundEnabled ? t('settings.on') : t('settings.off')}
          </button>
        </div>

        <div className="p-6 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {settings.botSpeechEnabled ? (
              <Volume2 size={20} className="text-[#F2CE5B] mt-0.5 shrink-0" />
            ) : (
              <VolumeX size={20} className="text-[#8E82A6] mt-0.5 shrink-0" />
            )}
            <div>
              <h3 className="font-medium text-[#F4F0FA]">{t('settings.botSpeech')}</h3>
              <p className="text-xs sm:text-sm text-[#AFA3C4] mt-0.5">{t('settings.botSpeechDesc')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ botSpeechEnabled: !settings.botSpeechEnabled })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.botSpeechEnabled
                ? 'bg-[#D4AF37] text-[#110B1B]'
                : 'bg-[#24193A] text-[#BDB3CE] border border-white/10'
            }`}
          >
            {settings.botSpeechEnabled ? t('settings.on') : t('settings.off')}
          </button>
        </div>

        <div className="p-6 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Smartphone size={20} className="text-[#F2CE5B] mt-0.5 shrink-0" />
            <div>
              <h3 className="font-medium text-[#F4F0FA]">{t('settings.compactCards')}</h3>
              <p className="text-xs sm:text-sm text-[#AFA3C4] mt-0.5">{t('settings.compactCardsDesc')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ compactMobileCards: !settings.compactMobileCards })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.compactMobileCards
                ? 'bg-[#D4AF37] text-[#110B1B]'
                : 'bg-[#24193A] text-[#BDB3CE] border border-white/10'
            }`}
          >
            {settings.compactMobileCards ? t('settings.on') : t('settings.off')}
          </button>
        </div>

        <div className="p-6 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <MessageSquare size={20} className="text-[#F2CE5B] mt-0.5 shrink-0" />
            <div>
              <h3 className="font-medium text-[#F4F0FA]">{t('settings.autoScroll')}</h3>
              <p className="text-xs sm:text-sm text-[#AFA3C4] mt-0.5">{t('settings.autoScrollDesc')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ autoScrollChat: !settings.autoScrollChat })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.autoScrollChat
                ? 'bg-[#D4AF37] text-[#110B1B]'
                : 'bg-[#24193A] text-[#BDB3CE] border border-white/10'
            }`}
          >
            {settings.autoScrollChat ? t('settings.on') : t('settings.off')}
          </button>
        </div>
      </section>

      {/* Cross-Platform Info */}
      <section className="border-t border-white/[0.08] pt-6 space-y-1.5">
        <h3 className="font-display text-base font-semibold text-[#F4F0FA]">
          {t('settings.yandexReady')}
        </h3>
        <p className="text-sm text-[#B7ACCB]">
          {t('settings.yandexDesc')}
          {yandexReady ? ' · Yandex Games SDK active.' : ''}
        </p>
      </section>
    </main>
  );
}
