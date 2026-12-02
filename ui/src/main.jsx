import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EuiProvider, useEuiTheme } from '@elastic/eui';
import { Nvidia } from './Nvidia';
import { TrafficPage } from './TrafficPage';

const STORAGE_KEY = 'soc-eval-color-mode';
function PageCanvas() {
  const { euiTheme } = useEuiTheme();
  useEffect(() => {
    document.documentElement.style.backgroundColor = euiTheme.colors.backgroundBaseRecessed;
  }, [euiTheme.colors.backgroundBaseRecessed]);
  return null;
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

  useEffect(() => {
    document.documentElement.style.colorScheme = colorMode;
  }, [colorMode]);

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
      {trafficView
        ? <TrafficPage colorMode={colorMode} onToggleColorMode={toggleColorMode} />
        : <Nvidia colorMode={colorMode} onToggleColorMode={toggleColorMode} />}
    </EuiProvider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
