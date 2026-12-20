import React from 'react';
import type { HubView, Language, PlayerIdentity } from '../types/hub';
import { translate } from '../i18n/translations';
import { AvatarBadge } from './AvatarBadge';
import { Home, Layers, Moon, Settings, User } from 'lucide-react';

interface HubHeaderProps {
  view: HubView;
  onNavigate: (view: HubView) => void;
  lang: Language;
  identity: PlayerIdentity;
  onSignIn: () => void;
  signingIn: boolean;
}

export function HubHeader({
  view,
  onNavigate,
  lang,
  identity,
  onSignIn,
  signingIn,
}: HubHeaderProps) {
  const t = (key: string) => translate(lang, key);

  const navItems: { id: HubView; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: t('nav.home'), icon: <Home size={18} /> },
    { id: 'uno', label: t('nav.uno'), icon: <Layers size={18} /> },
    { id: 'mafia', label: t('nav.mafia'), icon: <Moon size={18} /> },
    { id: 'profile', label: t('nav.profile'), icon: <User size={18} /> },
    { id: 'settings', label: t('nav.settings'), icon: <Settings size={18} /> },
  ];

  return (
    <>
      {/* Desktop & Mobile 3-zone Top Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#0B0812]/88 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F2CE5B] hover:text-[#F8DF8B] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-md"
          >
            UNO &amp; MAFIA
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded ${
                    active
                      ? 'text-[#F2CE5B]'
                      : 'text-[#BDB3CE] hover:text-[#F4F0FA]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-0.5 h-[2px] bg-[#D4AF37] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            {identity.isGuest ? (
              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#F2CE5B] text-[#110B1B] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2CE5B]"
              >
                {t('auth.signIn')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="flex items-center gap-2.5 pl-1.5 pr-3.5 py-1 rounded-xl bg-[#1B132B] hover:bg-[#231938] border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                <AvatarBadge avatarId={identity.avatarId} size="sm" />
                <span className="text-sm font-medium text-[#F4F0FA] max-w-[120px] truncate">
                  {identity.name}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Compact Mobile Bottom Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0B0812]/95 backdrop-blur-md border-t border-white/[0.08] flex items-center justify-around px-1"
      >
        {navItems.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] h-11 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'text-[#F2CE5B]' : 'text-[#A99EBE] hover:text-[#F4F0FA]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
