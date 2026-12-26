import { describe, it, expect } from 'vitest';
import { safeHttpUrl, displayUrl } from '@/utils/safeUrl';

describe('safeHttpUrl', () => {
  it('keeps http and https', () => {
    expect(safeHttpUrl('https://github.com/senigami/studio-tts-voxtral')).toBe('https://github.com/senigami/studio-tts-voxtral');
    expect(safeHttpUrl('http://example.com/a')).toBe('http://example.com/a');
  });
  it('drops every other scheme and junk', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
  it('shows host and path', () => {
    expect(displayUrl('https://github.com/senigami/studio-tts-voxtral')).toBe('github.com/senigami/studio-tts-voxtral');
  });
});
