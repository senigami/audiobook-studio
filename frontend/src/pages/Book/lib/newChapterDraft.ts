/**
 * What was typed while a new blank chapter was still being added, held by the
 * new chapter's id until its editor has loaded it.
 */
const drafts = new Map<string, string>();

export const holdDraft = (chapterId: string, text: string) => { drafts.set(chapterId, text); };
export const heldDraft = (chapterId: string) => drafts.get(chapterId);
export const dropDraft = (chapterId: string) => { drafts.delete(chapterId); };
