import { createContext } from 'react';

/** A word picked in the chapter text, to start a pronunciation entry with. */
export interface LexiconPrefill {
  word: string;
  /** Changes on every request, so the same word can be asked for twice. */
  nonce: number;
}

export const LexiconPrefillContext = createContext<LexiconPrefill | null>(null);
