import type { TtsEngine } from '@/types';

/**
 * Languages offered in the voice editor's Language menu even when no engine
 * declares them. The stored value stays a BCP-47 tag (it drives casting's
 * language filter); the menu shows each tag's name.
 */
const COMMON_LANGUAGE_TAGS = [
    'en-US', 'en-GB', 'es-ES', 'es-MX', 'fr-FR', 'de-DE', 'it-IT', 'pt-BR', 'pt-PT', 'pl-PL',
    'tr-TR', 'ru-RU', 'nl-NL', 'cs-CZ', 'ar', 'zh-CN', 'ja-JP', 'ko-KR', 'hi-IN', 'hu-HU',
];

const displayNames = new Map<string, Intl.DisplayNames | null>();

/**
 * "en-US" -> "American English", or "English (United States)" with `standard`;
 * an unknown tag comes back as typed.
 */
export function languageName(tag: string, languageDisplay: 'dialect' | 'standard' = 'dialect'): string {
    let names = displayNames.get(languageDisplay);
    if (names === undefined) {
        try {
            names = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay });
        } catch {
            names = null;
        }
        displayNames.set(languageDisplay, names);
    }
    try {
        return names?.of(tag) ?? tag;
    } catch {
        return tag;
    }
}

/**
 * Menu options: the common tags, every tag an engine declares, and the
 * voice's own tags (so a saved value always shows), named and sorted.
 */
export function languageOptions(current: string[], engines: TtsEngine[]): Array<{ id: string; label: string }> {
    const tags = new Set<string>([...COMMON_LANGUAGE_TAGS, ...current]);
    for (const engine of engines) {
        for (const tag of engine.languages ?? []) {
            if (typeof tag === 'string' && tag.trim()) tags.add(tag.trim());
        }
    }
    return [...tags]
        .map(id => ({ id, label: languageName(id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
}
