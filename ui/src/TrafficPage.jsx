import React, { useCallback, useEffect, useState } from 'react';
import { css } from '@emotion/react';
import { EuiButtonEmpty, EuiButtonIcon, EuiFlexGroup, EuiFlexItem, EuiSpacer, EuiTitle, useEuiTheme } from '@elastic/eui';
import GpuTrafficExplainer from './GpuTrafficExplainer';
import { sitePath } from './site';
import { readTrafficSelection, trafficQuery } from './trafficLocation';

/** The report's exact EUI explainer, with a bounded canvas for a separate tab. */
export function TrafficPage({ colorMode, onToggleColorMode }) {
  const { euiTheme } = useEuiTheme();
  const [selection, setSelection] = useState(() => readTrafficSelection(window.location.search, window.location.hash));
  const onSelectionChange = useCallback((next) => {
    setSelection((current) => current.profile === next.profile && current.scenario === next.scenario ? current : next);
  }, []);
  const series = colorMode === 'dark' ? ['#37B8DC', '#FF995E'] : ['#0DA1C9', '#ED6723'];
  const reportHref = `${sitePath('index.html')}?${trafficQuery(selection)}#sec-explainer`;
  const themeLabel = colorMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  useEffect(() => {
    document.title = 'Inference traffic - NVIDIA NIM × AlertZero';
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.search = trafficQuery(selection, true);
    url.hash = '';
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }, [selection]);

  return (
    <main
      data-test-subj="traffic-page"
      css={css`
        box-sizing: border-box;
        inline-size: 100%;
        max-inline-size: 1400px;
        min-block-size: 100vh;
        margin-inline: auto;
        padding: ${euiTheme.size.base} ${euiTheme.size.l};
        --viz-series-1: ${series[0]};
        --viz-series-2: ${series[1]};
        @media (max-width: ${euiTheme.breakpoint.s}px) {
          padding: ${euiTheme.size.base};
        }
      `}
    >
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" gutterSize="m" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiButtonEmpty href={reportHref} iconType="chevronSingleLeft" size="s">Back to report</EuiButtonEmpty>
        </EuiFlexItem>
        <EuiFlexItem grow css={css`@media (max-width: ${euiTheme.breakpoint.s}px) { order: 3; flex-basis: 100%; }`}>
          <EuiTitle size="s"><h1>From AlertZero to the GPUs</h1></EuiTitle>
        </EuiFlexItem>
        <EuiFlexItem grow={false} css={css`@media (max-width: ${euiTheme.breakpoint.s}px) { order: 2; margin-inline-start: auto; }`}>
          <EuiButtonIcon iconType={colorMode === 'dark' ? 'sun' : 'moon'} aria-label={themeLabel} title={themeLabel} onClick={onToggleColorMode} />
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <GpuTrafficExplainer
        fullscreen
        defaultProfile={selection.profile}
        defaultScenario={selection.scenario}
        onSelectionChange={onSelectionChange}
      />
    </main>
  );
}
