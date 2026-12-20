import React from 'react';
import { Crown, Diamond, Flower2, Flame, Shield, Spade } from 'lucide-react';
import { AVATAR_OPTIONS } from '../types/hub';

interface AvatarBadgeProps {
  avatarId: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function AvatarBadge({ avatarId, size = 'md', className = '' }: AvatarBadgeProps) {
  const opt = AVATAR_OPTIONS.find((a) => a.id === avatarId) || AVATAR_OPTIONS[0];
  const dims =
    size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  const iconSize = size === 'sm' ? 15 : size === 'lg' ? 24 : 18;

  const renderIcon = () => {
    switch (opt.id) {
      case 'crown':
        return <Crown size={iconSize} style={{ color: opt.accent }} />;
      case 'spade':
        return <Spade size={iconSize} style={{ color: opt.accent }} />;
      case 'rose':
        return <Flower2 size={iconSize} style={{ color: opt.accent }} />;
      case 'emerald':
        return <Shield size={iconSize} style={{ color: opt.accent }} />;
      case 'azure':
        return <Diamond size={iconSize} style={{ color: opt.accent }} />;
      default:
        return <Flame size={iconSize} style={{ color: opt.accent }} />;
    }
  };

  return (
    <div
      className={`${dims} rounded-xl flex items-center justify-center shrink-0 border border-white/10 ${className}`}
      style={{ backgroundColor: opt.bg }}
      aria-hidden="true"
    >
      {renderIcon()}
    </div>
  );
}
