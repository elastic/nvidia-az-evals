import React, { useEffect, useRef, useState } from 'react';
import { css } from '@emotion/react';
import { useEuiTheme } from '@elastic/eui';

const GLOWS = [
  { size: '620px 320px', at: '8% 0%', rgb: '240, 78, 152', light: 0.1, dark: 0.14 },
  { size: '560px 340px', at: '92% 8%', rgb: '27, 169, 245', light: 0.13, dark: 0.16 },
  { size: '520px 280px', at: '62% 100%', rgb: '0, 191, 179', light: 0.1, dark: 0.12 },
  { size: '420px 240px', at: '30% 85%', rgb: '254, 197, 20', light: 0.1, dark: 0.08 },
];

const COMPACT_GLOWS = [
  { size: '620px 300px', at: '8% 0%', rgb: '240, 78, 152', light: 0.1, dark: 0.14 },
  { size: '560px 320px', at: '92% 8%', rgb: '27, 169, 245', light: 0.13, dark: 0.16 },
  { size: '520px 260px', at: '62% 100%', rgb: '0, 191, 179', light: 0.09, dark: 0.12 },
];

function spotAllowed() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: fine)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function HeroBackground({ glow = true, variant = 'default' }) {
  const { colorMode, euiTheme } = useEuiTheme();
  const spotRef = useRef(null);
  const [spotlight, setSpotlight] = useState(spotAllowed);
  const dark = colorMode === 'DARK';
  const compact = variant === 'compact';
  const glowSet = compact ? COMPACT_GLOWS : GLOWS;
  const dot = dark ? 'rgba(150, 170, 235, 0.20)' : 'rgba(60, 80, 150, 0.22)';
  const spot = dark ? 'rgba(125, 181, 255, 0.42)' : 'rgba(40, 72, 201, 0.36)';

  useEffect(() => {
    const fine = window.matchMedia('(pointer: fine)');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setSpotlight(fine.matches && !reduce.matches);
    sync();
    fine.addEventListener('change', sync);
    reduce.addEventListener('change', sync);
    return () => {
      fine.removeEventListener('change', sync);
      reduce.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => {
    const node = spotRef.current;
    const hero = node?.closest('[data-hero]');
    if (!node || !hero || !spotlight) return undefined;
    let frame = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      frame = 0;
      const rect = hero.getBoundingClientRect();
      node.style.setProperty('--mx', `${x - rect.left}px`);
      node.style.setProperty('--my', `${y - rect.top}px`);
      node.style.opacity = '1';
    };
    const onMove = (event) => {
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      node.style.opacity = '0';
    };
    hero.addEventListener('pointermove', onMove);
    hero.addEventListener('pointerleave', onLeave);
    return () => {
      hero.removeEventListener('pointermove', onMove);
      hero.removeEventListener('pointerleave', onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [spotlight]);

  const layer = css`
    position: absolute;
    inset: 0;
    pointer-events: none;
  `;
  const glows = css`
    ${layer};
    background: ${glowSet.map(
      (item) =>
        `radial-gradient(${item.size} at ${item.at}, rgba(${item.rgb}, ${dark ? item.dark : item.light}) 0%, transparent 70%)`,
    ).join(', ')};
    ${compact
      ? `
    -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 38%, transparent 100%);
    mask-image: linear-gradient(to bottom, #000 0%, #000 38%, transparent 100%);
    `
      : ''}
  `;
  const dots = css`
    ${layer};
    background-image: radial-gradient(circle, ${dot} 1.3px, transparent 1.4px);
    background-size: 22px 22px;
    -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 ${compact ? '45%' : '50%'}, transparent 100%);
    mask-image: linear-gradient(to bottom, #000 0%, #000 ${compact ? '45%' : '50%'}, transparent 100%);
    ${compact
      ? ''
      : `
    @media (max-width: 999px) {
      -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 28%, transparent 70%);
      mask-image: linear-gradient(to bottom, #000 0%, #000 28%, transparent 70%);
    }
    `}
  `;
  const spotlightLayer = css`
    ${layer};
    opacity: 0;
    background-image: radial-gradient(circle, ${spot} 1.9px, transparent 2px);
    background-size: 22px 22px;
    -webkit-mask-image: radial-gradient(190px circle at var(--mx, -400px) var(--my, -400px), #000 0%, transparent 70%);
    mask-image: radial-gradient(190px circle at var(--mx, -400px) var(--my, -400px), #000 0%, transparent 70%);
  `;
  const frame = css`
    position: absolute;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    inset-inline: ${compact ? '0' : 'calc(50% - 50vw)'};
    inset-block-end: 0;
    inset-block-start: ${compact ? '0' : `calc(-1 * var(--euiFixedHeadersOffset, ${euiTheme.size.xxxl}))`};
  `;

  return (
    <div css={frame} aria-hidden="true" data-test-subj="hero-background">
      {glow ? <div css={glows} /> : null}
      <div css={dots} data-test-subj="hero-dots" />
      {spotlight ? <div css={spotlightLayer} ref={spotRef} data-test-subj="hero-spotlight" /> : null}
    </div>
  );
}
