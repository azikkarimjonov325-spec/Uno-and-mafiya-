import React from 'react';
import { Ban, Repeat2, Sparkles } from 'lucide-react';
import type { UnoCard, UnoColor } from '../../types/uno';

export const UNO_COLOR_STYLES: Record<
  UnoColor | 'wild',
  { bg: string; border: string; ovalText: string; label: string; dot: string }
> = {
  red: {
    bg: 'bg-gradient-to-br from-[#F43F5E] via-[#E11D48] to-[#9F1239]',
    border: 'border-white/90',
    ovalText: 'text-[#BE123C]',
    label: 'R',
    dot: 'bg-[#E11D48]',
  },
  blue: {
    bg: 'bg-gradient-to-br from-[#3B82F6] via-[#2563EB] to-[#1D4ED8]',
    border: 'border-white/90',
    ovalText: 'text-[#1D4ED8]',
    label: 'B',
    dot: 'bg-[#2563EB]',
  },
  green: {
    bg: 'bg-gradient-to-br from-[#22C55E] via-[#16A34A] to-[#15803D]',
    border: 'border-white/90',
    ovalText: 'text-[#15803D]',
    label: 'G',
    dot: 'bg-[#16A34A]',
  },
  yellow: {
    bg: 'bg-gradient-to-br from-[#FACC15] via-[#EAB308] to-[#CA8A04]',
    border: 'border-white/90',
    ovalText: 'text-[#A16207]',
    label: 'Y',
    dot: 'bg-[#EAB308]',
  },
  wild: {
    bg: 'bg-gradient-to-br from-[#2E1065] via-[#181029] to-[#090611]',
    border: 'border-[#F2CE5B]',
    ovalText: 'text-[#F2CE5B]',
    label: 'W',
    dot: 'bg-gradient-to-tr from-[#E11D48] via-[#EAB308] to-[#2563EB]',
  },
};

interface UnoCardViewProps {
  card: UnoCard;
  size?: 'sm' | 'md' | 'lg';
  playable?: boolean;
  dimmed?: boolean;
  onClick?: () => void;
  className?: string;
}

export function UnoCardView({
  card,
  size = 'md',
  playable = false,
  dimmed = false,
  onClick,
  className = '',
}: UnoCardViewProps) {
  const style = UNO_COLOR_STYLES[card.color];

  const dims =
    size === 'sm'
      ? 'w-14 h-20 rounded-xl'
      : size === 'lg'
        ? 'w-28 h-40 sm:w-32 sm:h-46 rounded-2xl'
        : 'w-[76px] h-[112px] sm:w-[92px] sm:h-[136px] rounded-2xl';

  const centerTextSize =
    size === 'sm' ? 'text-xl' : size === 'lg' ? 'text-5xl' : 'text-3xl sm:text-4xl';
  const cornerTextSize =
    size === 'sm' ? 'text-[10px]' : size === 'lg' ? 'text-sm' : 'text-xs';

  const renderSymbol = (isCenter: boolean) => {
    const iconPx = isCenter
      ? size === 'sm'
        ? 22
        : size === 'lg'
          ? 44
          : 32
      : size === 'sm'
        ? 10
        : 13;

    if (card.value === 'skip') return <Ban size={iconPx} strokeWidth={2.6} />;
    if (card.value === 'reverse') return <Repeat2 size={iconPx} strokeWidth={2.6} />;
    if (card.value === 'draw2') return <span>+2</span>;
    if (card.value === 'wild4') return <span>+4</span>;
    if (card.value === 'wild') return <Sparkles size={iconPx} strokeWidth={2.3} />;
    return <span>{card.value}</span>;
  };

  const interactiveClasses = onClick
    ? playable
      ? 'cursor-pointer hover:-translate-y-4 hover:scale-[1.05] shadow-[0_12px_28px_-8px_rgba(242,206,91,0.55)] ring-2 ring-[#F2CE5B]/90'
      : dimmed
        ? 'cursor-not-allowed opacity-45 saturate-50'
        : 'cursor-pointer hover:-translate-y-1'
    : '';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick || (dimmed && !playable)}
      aria-label={`${card.color} ${card.value}`}
      className={`relative select-none border-[3px] ${dims} ${style.bg} ${style.border} p-1.5 flex items-center justify-center transition-all duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F2CE5B] ${interactiveClasses} ${className}`}
    >
      {/* Top-left corner rank */}
      <span
        className={`absolute top-1 left-1.5 font-display font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] leading-none ${cornerTextSize}`}
      >
        {renderSymbol(false)}
      </span>

      {/* Center oval emblem */}
      {card.color === 'wild' ? (
        <div className="w-[78%] h-[68%] rounded-full bg-[#0F091C] border-2 border-[#F2CE5B]/60 flex items-center justify-center -rotate-12 overflow-hidden relative">
          {/* 4-color quadrant prism */}
          <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 opacity-80">
            <div className="bg-[#E11D48]" />
            <div className="bg-[#2563EB]" />
            <div className="bg-[#16A34A]" />
            <div className="bg-[#EAB308]" />
          </div>
          <div className="relative z-10 w-[82%] h-[82%] rounded-full bg-[#0B0812]/90 flex items-center justify-center font-display font-bold text-[#F2CE5B] rotate-12 drop-shadow">
            <span className={centerTextSize}>{renderSymbol(true)}</span>
          </div>
        </div>
      ) : (
        <div
          className={`w-[80%] h-[70%] rounded-full bg-white/95 flex items-center justify-center -rotate-12 shadow-inner ${style.ovalText}`}
        >
          <span className={`font-display font-bold rotate-12 leading-none ${centerTextSize}`}>
            {renderSymbol(true)}
          </span>
        </div>
      )}

      {/* Bottom-right corner rank */}
      <span
        className={`absolute bottom-1 right-1.5 font-display font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] leading-none rotate-180 ${cornerTextSize}`}
      >
        {renderSymbol(false)}
      </span>
    </button>
  );
}

export function UnoCardBack({ size = 'md', onClick, count }: { size?: 'sm' | 'md' | 'lg'; onClick?: () => void; count?: number }) {
  const dims =
    size === 'sm'
      ? 'w-10 h-14 rounded-lg'
      : size === 'lg'
        ? 'w-28 h-40 sm:w-32 sm:h-46 rounded-2xl'
        : 'w-20 h-28 sm:w-24 sm:h-34 rounded-2xl';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`relative border-[3px] border-[#F2CE5B]/80 bg-gradient-to-br from-[#2B124C] via-[#190C2E] to-[#0B0812] ${dims} flex items-center justify-center shadow-lg transition-transform ${
        onClick ? 'cursor-pointer hover:-translate-y-1 hover:border-[#F2CE5B]' : ''
      }`}
    >
      <div className="w-[78%] h-[68%] rounded-full bg-gradient-to-tr from-[#E11D48] via-[#EAB308] to-[#2563EB] flex items-center justify-center -rotate-12 p-[2px]">
        <div className="w-full h-full rounded-full bg-[#130C21] flex items-center justify-center">
          <span className={`font-display font-bold text-[#F2CE5B] rotate-12 ${size === 'sm' ? 'text-[9px]' : 'text-sm sm:text-base'}`}>
            UNO
          </span>
        </div>
      </div>
      {typeof count === 'number' && (
        <span className="absolute -bottom-2 -right-2 px-1.5 py-0.5 rounded-md bg-[#130C21] border border-[#F2CE5B]/60 font-mono text-[11px] font-semibold text-[#F2CE5B] tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}
