import React, { useEffect, useState } from 'react';
import { css } from '@emotion/react';
import { createRoot } from 'react-dom/client';
import { EuiIcon, EuiLoadingSpinner, EuiProvider, EuiText, EuiTitle, useEuiTheme } from '@elastic/eui';
import { Nvidia } from './Nvidia';
import { TrafficPage } from './TrafficPage';

const STORAGE_KEY = 'soc-eval-color-mode';
const SPLASH_SEEN_KEY = 'soc-eval-desktop-splash';
const NARROW_SCREEN = '(max-width: 767px)';
const SPLASH_MS = 3000;

function splashNeeded() {
  return window.matchMedia(NARROW_SCREEN).matches && !sessionStorage.getItem(SPLASH_SEEN_KEY);
}

function PageCanvas() {
  const { euiTheme } = useEuiTheme();
  useEffect(() => {
    document.documentElement.style.backgroundColor = euiTheme.colors.backgroundBaseRecessed;
  }, [euiTheme.colors.backgroundBaseRecessed]);
  return null;
}

function DesktopSplash() {
  const { euiTheme } = useEuiTheme();
  const frame = css`
    position: fixed;
    z-index: ${euiTheme.levels.mask};
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: ${euiTheme.size.xl};
    background: ${euiTheme.colors.backgroundBaseRecessed};
    text-align: center;
  `;
  const stack = css`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${euiTheme.size.m};
    max-inline-size: 280px;
  `;
  return (
    <div css={frame} role="status" data-test-subj="desktop-splash">
      <div css={stack}>
        <EuiIcon type="logoElastic" size="xl" aria-hidden="true" />
        <EuiTitle size="s">
          <h1>Agentic SOC Eval</h1>
        </EuiTitle>
        <EuiText size="s" color="subdued">
          <p>This site is best viewed on a desktop.</p>
        </EuiText>
        <EuiLoadingSpinner size="l" />
      </div>
    </div>
  );
}

function readColorMode() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function Root() {
  const trafficView = new URLSearchParams(window.location.search).get('view') === 'traffic';
  const [colorMode, setColorMode] = useState(readColorMode);
  const [splash, setSplash] = useState(() => !trafficView && splashNeeded());

  useEffect(() => {
    document.documentElement.style.colorScheme = colorMode;
  }, [colorMode]);

  useEffect(() => {
    if (!splash) return undefined;
    sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => setSplash(false), SPLASH_MS);
    return () => {
      document.body.style.overflow = previous;
      clearTimeout(timer);
    };
  }, [splash]);

  function toggleColorMode() {
    setColorMode((mode) => {
      const next = mode === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* Storage can be unavailable in an offline/private window. */ }
      return next;
    });
  }


  return (
    <EuiProvider colorMode={colorMode}>
      <PageCanvas />
      {splash ? <DesktopSplash /> : null}
      {trafficView
        ? <TrafficPage colorMode={colorMode} onToggleColorMode={toggleColorMode} />
        : <Nvidia colorMode={colorMode} onToggleColorMode={toggleColorMode} />}
    </EuiProvider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
