import type { Language } from '../types/hub';

let speechEnabled = true;

export function setBotSpeechEnabled(enabled: boolean) {
  speechEnabled = enabled;
  if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

const LANG_TAGS: Record<Language, string[]> = {
  uz: ['uz-UZ', 'uz', 'tr-TR', 'ru-RU'],
  ru: ['ru-RU', 'ru'],
  en: ['en-US', 'en-GB', 'en'],
};

function pickVoice(lang: Language): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const prefs = LANG_TAGS[lang];
  for (const tag of prefs) {
    const exact = voices.find((v) => v.lang.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
  }
  for (const tag of prefs) {
    const prefix = tag.split('-')[0].toLowerCase();
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (match) return match;
  }
  return null;
}

export function speakBotLine(text: string, lang: Language, speakerSeed?: string) {
  if (!speechEnabled || !text.trim()) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    // Keep queue tidy so bots do not stack old lines
    if (window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
    const utter = new SpeechSynthesisUtterance(text);
    const targetTag = LANG_TAGS[lang][0];
    utter.lang = targetTag;
    const voice = pickVoice(lang);
    if (voice) utter.voice = voice;

    // Slight pitch variation per bot name so speakers feel distinct
    let hash = 0;
    if (speakerSeed) {
      for (let i = 0; i < speakerSeed.length; i++) hash = (hash * 31 + speakerSeed.charCodeAt(i)) % 97;
    }
    utter.pitch = 0.88 + (hash % 15) * 0.02;
    utter.rate = lang === 'en' ? 1.02 : 0.98;
    utter.volume = 0.9;
    window.speechSynthesis.speak(utter);
  } catch {
    // Speech synthesis unavailable in headless/restricted contexts
  }
}
