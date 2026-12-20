import type { Language } from '../types/hub';

interface YandexSdk {
  environment?: { i18n?: { lang?: string } };
  features?: {
    LoadingAPI?: { ready: () => void };
    GameplayAPI?: { start: () => void; stop: () => void };
  };
  adv?: {
    showFullscreenAdv: (opts?: { callbacks?: { onClose?: (wasShown: boolean) => void; onError?: (err: unknown) => void } }) => void;
    showRewardedVideo: (opts?: { callbacks?: { onRewarded?: () => void; onClose?: () => void; onError?: (err: unknown) => void } }) => void;
  };
  getPlayer?: (opts?: { scopes?: boolean }) => Promise<{
    getName: () => string;
    getData: (keys?: string[]) => Promise<Record<string, unknown>>;
    setData: (data: Record<string, unknown>, flush?: boolean) => Promise<void>;
  }>;
}

declare global {
  interface Window {
    YaGames?: {
      init: () => Promise<YandexSdk>;
    };
    __yandexSdkPromise?: Promise<boolean>;
  }
}

let cachedSdk: YandexSdk | null = null;
let initAttempted = false;

export function isYandexHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase();
  const ref = (document.referrer || '').toLowerCase();
  return (
    host.includes('yandex') ||
    host.includes('yastatic.net') ||
    ref.includes('yandex') ||
    window.location.search.includes('yandex=1')
  );
}

export async function initYandexSdk(): Promise<boolean> {
  if (initAttempted) return cachedSdk !== null;
  initAttempted = true;
  if (typeof window === 'undefined') return false;
  if (!window.YaGames && window.__yandexSdkPromise) {
    try {
      await window.__yandexSdkPromise;
    } catch {
      return false;
    }
  }
  if (!window.YaGames) return false;
  try {
    cachedSdk = await window.YaGames.init();
    cachedSdk?.features?.LoadingAPI?.ready();
    return true;
  } catch {
    cachedSdk = null;
    return false;
  }
}

export function getYandexLanguage(): Language | null {
  const raw = cachedSdk?.environment?.i18n?.lang?.toLowerCase();
  if (!raw) return null;
  if (raw.startsWith('uz')) return 'uz';
  if (raw.startsWith('ru')) return 'ru';
  if (raw.startsWith('en')) return 'en';
  return null;
}

export function yandexGameplayStart(): void {
  try {
    cachedSdk?.features?.GameplayAPI?.start();
  } catch {
    // No-op outside Yandex Games
  }
}

export function yandexGameplayStop(): void {
  try {
    cachedSdk?.features?.GameplayAPI?.stop();
  } catch {
    // No-op outside Yandex Games
  }
}

export async function showYandexFullscreenAd(): Promise<void> {
  if (!cachedSdk?.adv) return;
  await new Promise<void>((resolve) => {
    cachedSdk!.adv!.showFullscreenAdv({
      callbacks: {
        onClose: () => resolve(),
        onError: () => resolve(),
      },
    });
  });
}

export async function showYandexRewardedAd(onReward: () => void): Promise<boolean> {
  if (!cachedSdk?.adv) return false;
  return new Promise<boolean>((resolve) => {
    let rewarded = false;
    cachedSdk!.adv!.showRewardedVideo({
      callbacks: {
        onRewarded: () => {
          rewarded = true;
          onReward();
        },
        onClose: () => resolve(rewarded),
        onError: () => resolve(false),
      },
    });
  });
}
