import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const build = vi.hoisted(() => ({ demo: false }));
vi.mock('@/help/topicHref', async () => {
  const app = await vi.importActual<typeof import('@/help/topicHref')>('@/help/topicHref');
  const demo = await vi.importActual<typeof import('@/help/topicHref.demo')>('@/help/topicHref.demo');
  return { topicHref: (page: string) => (build.demo ? demo : app).topicHref(page) };
});

import { HelpPage } from '@/pages/Help/HelpPage';

const topicLink = () => {
  render(<MemoryRouter initialEntries={['/help']}><Routes><Route path="/help/*" element={<HelpPage />} /></Routes></MemoryRouter>);
  return screen.getAllByRole('link', { name: 'Voice Lab' })[0].getAttribute('href');
};

describe("a Help topic's own address", () => {
  it('is the Help page inside Studio', () => {
    build.demo = false;
    expect(topicLink()).toBe('/help/user-guide/voice-lab');
  });

  it("is the demo page's handbook in the public demo, where a new tab has no /help", () => {
    build.demo = true;
    expect(topicLink()).toBe('#/handbook/user-guide/voice-lab');
  });

  it('is swapped in by the demo build', () => {
    expect(readFileSync('vite.demo.config.ts', 'utf8')).toContain("find: '@/help/topicHref', replacement: path.resolve(__dirname, 'src/help/topicHref.demo.ts')");
  });
});
