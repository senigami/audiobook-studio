/**
 * Demo entry point: puts the sample server in place, then renders DemoApp.
 * Global CSS mirrors frontend/src/main.tsx.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted fonts, as in frontend/src/main.tsx.
import '@fontsource-variable/inter';
import '@fontsource-variable/geist';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/700.css';
import '@fontsource-variable/lexend';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@/theme/index.css';
import { applyTheme, loadThemePref, saveThemePref } from '@/utils/theme';
import { createSampleServer } from './sampleServer/server';
import { installSampleServer } from './sampleServer/install';
import { DemoApp } from './DemoApp';
import { themeFromAddress } from './route';

const server = createSampleServer();
installSampleServer(server);
const theme = themeFromAddress(window.location);
if (theme) saveThemePref(theme);
applyTheme(loadThemePref());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoApp server={server} />
  </StrictMode>,
);
