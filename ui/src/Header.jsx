// Header derived from the merged NVIDIA report; unrelated evaluation navigation is omitted.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { css } from '@emotion/react';
import { EuiBadge, EuiButtonIcon, EuiHeader, EuiHeaderSection, EuiHeaderSectionItem, EuiHideFor, EuiIcon, EuiTabs, EuiTab, EuiTitle, useEuiTheme } from '@elastic/eui';
import { sitePath } from './site';
const NAV = [['index.html', 'NVIDIA NIM report']];

export function Header({ colorMode, onToggleColorMode, page, overlay = false, elevateOnScroll = false, contentInset = false }) {
  const { euiTheme } = useEuiTheme();
  const toDark = colorMode !== 'dark';
  const label = toDark ? 'Switch to dark mode' : 'Switch to light mode';
  const frameRef = useRef(null);
  const brandRef = useRef(null);
  const actionsRef = useRef(null);
  const tabsRef = useRef(null);
  const [tabsWrap, setTabsWrap] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!overlay) return undefined;
    const onScroll = () => {
      const next = window.scrollY > (elevateOnScroll ? 0 : 8);
      setScrolled((current) => (current === next ? current : next));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [overlay, elevateOnScroll]);
  const badgeGap = css`
    margin-inline-end: ${euiTheme.size.m};
  `;
  const brandLink = css`
    display: inline-flex;
    align-items: center;
    gap: ${euiTheme.size.s};
    color: inherit;
    text-decoration: none;
    white-space: nowrap;
  `;
  const edgeSlot = css`
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    align-self: stretch;
    min-block-size: ${euiTheme.size.xxxl};
  `;
  const actionsSlot = css`
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    align-self: stretch;
    min-block-size: ${euiTheme.size.xxxl};
    margin-inline-start: auto;
  `;
  const headerTabsSlot = css`
    position: absolute;
    inset-inline-start: 50%;
    transform: translateX(-50%);
    inset-block: 0;
    display: flex;
    align-items: flex-end;
    max-inline-size: 100%;
    z-index: 1;
    ${tabsWrap
      ? `
        position: static;
        transform: none;
        inset: auto;
        flex: 1 0 100%;
        max-inline-size: 100%;
      `
      : ''}
  `;
  const headerFrame = css`
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 1200px;
    block-size: ${tabsWrap ? 'auto' : '100%'};
    margin-inline: auto;
    padding-inline: ${contentInset ? '28px' : '0'};
  `;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const brand = brandRef.current;
    const actions = actionsRef.current;
    const tabs = tabsRef.current;
    if (!frame || !brand || !actions || !tabs) return undefined;
    const syncOffset = () => {
      const header = frame.closest('[data-fixed-header]');
      if (!header) return;
      document.documentElement.style.setProperty(
        '--euiFixedHeadersOffset',
        `${Math.ceil(header.getBoundingClientRect().height)}px`,
      );
    };
    const measure = () => {
      const tabItems = tabs.querySelectorAll('[role="tab"]');
      const gap = Number.parseFloat(getComputedStyle(tabs).columnGap) || 0;
      const natural = [...tabItems].reduce((sum, tab) => sum + tab.offsetWidth, 0) + gap * Math.max(0, tabItems.length - 1);
      const frameStyle = getComputedStyle(frame);
      const inner = frame.clientWidth - (Number.parseFloat(frameStyle.paddingLeft) || 0) - (Number.parseFloat(frameStyle.paddingRight) || 0);
      const side = Math.max(brand.offsetWidth, actions.offsetWidth);
      const next = natural + side * 2 + Number.parseFloat(euiTheme.size.base) > inner;
      setTabsWrap((current) => (current === next ? current : next));
      syncOffset();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--euiFixedHeadersOffset');
    };
  }, [euiTheme.size.base]);
  useLayoutEffect(() => {
    const header = frameRef.current?.closest('[data-fixed-header]');
    if (!header) return;
    document.documentElement.style.setProperty(
      '--euiFixedHeadersOffset',
      `${Math.ceil(header.getBoundingClientRect().height)}px`,
    );
  }, [tabsWrap]);
  return (
    <EuiHeader
      position="fixed"
      style={{
        ...(contentInset ? { paddingInline: 0 } : null),
        ...(overlay
          ? elevateOnScroll
            ? {
                backgroundColor: scrolled ? euiTheme.colors.backgroundBasePlain : 'transparent',
                backgroundImage: 'none',
                boxShadow: scrolled
                  ? colorMode === 'dark'
                    ? '0 1px 2px rgba(0, 0, 0, 0.35)'
                    : '0 1px 2px rgba(40, 56, 110, 0.12)'
                  : 'none',
                borderBottom: `1px solid ${
                  scrolled
                    ? euiTheme.colors.borderBasePlain
                    : colorMode === 'dark'
                      ? 'rgba(160, 180, 255, 0.12)'
                      : 'rgba(40, 56, 110, 0.10)'
                }`,
                borderBlockEnd: `1px solid ${
                  scrolled
                    ? euiTheme.colors.borderBasePlain
                    : colorMode === 'dark'
                      ? 'rgba(160, 180, 255, 0.12)'
                      : 'rgba(40, 56, 110, 0.10)'
                }`,
                transition: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                  ? 'none'
                  : 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease',
              }
            : {
                backgroundColor: scrolled ? euiTheme.colors.backgroundBasePlain : 'transparent',
                backgroundImage: 'none',
                boxShadow: 'none',
                borderBottom: `1px solid ${colorMode === 'dark' ? 'rgba(160, 180, 255, 0.12)' : 'rgba(40, 56, 110, 0.10)'}`,
                borderBlockEnd: `1px solid ${colorMode === 'dark' ? 'rgba(160, 180, 255, 0.12)' : 'rgba(40, 56, 110, 0.10)'}`,
                transition: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'background-color 180ms ease',
              }
          : null),
        ...(tabsWrap ? { height: 'auto', minHeight: euiTheme.size.xxxl } : null),
      }}
    >
      <div css={headerFrame} ref={frameRef}>
      <div css={edgeSlot} ref={brandRef}>
      <EuiHeaderSection>
        <EuiHeaderSectionItem>
          <a href={sitePath('index.html')} css={brandLink}>
            <EuiIcon type="logoElastic" size="l" aria-hidden="true" />
            <EuiTitle size="xxs">
              <span>Agentic SOC Eval</span>
            </EuiTitle>
          </a>
        </EuiHeaderSectionItem>
      </EuiHeaderSection>
      </div>
      <div css={actionsSlot} ref={actionsRef}>
      <EuiHeaderSection side="right">
        <EuiHeaderSectionItem>
          <EuiHideFor sizes={['xs', 's']}>
            <span css={badgeGap}>
              <EuiBadge color="accent">PUBLIC EVALUATION</EuiBadge>
            </span>
          </EuiHideFor>
        </EuiHeaderSectionItem>
        <EuiHeaderSectionItem>
          <EuiButtonIcon
            iconType={toDark ? 'moon' : 'sun'}
            size="s"
            color="text"
            aria-label={label}
            onClick={onToggleColorMode}
            data-test-subj="theme-toggle"
          />
        </EuiHeaderSectionItem>
      </EuiHeaderSection>
      </div>
      <div css={headerTabsSlot}>
        <EuiTabs
          ref={tabsRef}
          bottomBorder={false}
          aria-label="App navigation"
          style={
            tabsWrap
              ? { flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden', WebkitOverflowScrolling: 'touch' }
              : undefined
          }
        >
          {NAV.map(([href, text]) => (
            <EuiTab
              key={href}
              href={sitePath(href === 'index.html' || href.endsWith('/') ? href : `${href}?v=eui`)}
              isSelected={page === 'nvidia/' || href === page}
              style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              {text}
            </EuiTab>
          ))}
        </EuiTabs>
      </div>
      </div>
    </EuiHeader>
  );
}

