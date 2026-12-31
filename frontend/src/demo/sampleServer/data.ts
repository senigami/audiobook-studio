/** The recorded answers, merged into one map keyed by route. */

const FORMAT_VERSION = 1;

interface DataFile {
  version: number;
  recordedAt: number;
  answers: Record<string, unknown>;
}

const files = import.meta.glob<DataFile>('./data/*.json', { eager: true, import: 'default' });

/** Moves recorded times up to now, so history never reads as months old. */
const rebase = (value: any, shift: number): any => {
  if (Array.isArray(value)) return value.map(item => rebase(item, shift));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    typeof item === 'number' && item > 1e9 && /(_at|_modified|timestamp)$/.test(key)
      ? item + shift
      : rebase(item, shift),
  ]));
};

/** A fresh, mutable copy of every answer. */
export const loadAnswers = (): Record<string, any> => {
  const answers: Record<string, any> = {};
  for (const [name, file] of Object.entries(files)) {
    if (file.version !== FORMAT_VERSION) {
      throw new Error(`Sample data ${name} has version ${file.version}, expected ${FORMAT_VERSION}`);
    }
    Object.assign(answers, rebase(file.answers, Math.floor(Date.now() / 1000) - file.recordedAt));
  }
  return answers;
};
