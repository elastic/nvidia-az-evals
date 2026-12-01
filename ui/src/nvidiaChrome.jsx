import { HeroBackground } from './HeroBackground';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { css } from '@emotion/react';
import { EuiButton, EuiFlexGroup, EuiFlexItem, EuiLink, EuiText, EuiTitle, useEuiTheme } from '@elastic/eui';
import { sitePath } from './site';

export const SIDE_NAV_ITEMS = [
  { id: 'sec-overview', title: 'Overview & architecture' },
  { id: 'sec-sizing', title: 'Workload planning' },
  { id: 'sec-results', title: 'Results' },
  { id: 'sec-tests', title: 'Individual tests' },
  { id: 'sec-setup', title: 'Customer setup guide' },
  { id: 'sec-screenshots', title: 'Public evidence' },
];

/** Scroll-spy order: Individual tests sits inside Results. */
export const SIDE_NAV_SPY_IDS = SIDE_NAV_ITEMS.map((item) => item.id);

export const SETUP_STAGES = [
  { id: 'setup-host', number: 1, title: 'Prepare Linux and GPU containers' },
  { id: 'setup-model', number: 2, title: 'Pin the image and obtain model files' },
  { id: 'setup-engine', number: 3, title: 'Understand and retain the engine settings' },
  { id: 'setup-compose', number: 4, title: 'Install the two-replica configuration' },
  { id: 'setup-smoke', number: 5, title: 'Validate model, streaming and tools' },
  { id: 'setup-gateway', number: 6, title: 'Install authentication and compression' },
  { id: 'setup-network', number: 7, title: 'Provide stable TLS connectivity' },
  { id: 'setup-elastic', number: 8, title: 'Create and test the inference endpoint' },
  { id: 'setup-routing', number: 9, title: 'Restrict all worker routes to NIM' },
  { id: 'setup-workers', number: 10, title: 'Onboard all six native workers' },
  { id: 'setup-reviews', number: 11, title: 'Enable review and proposal dependencies' },
  { id: 'setup-acceptance', number: 12, title: 'Commission and monitor the service' },
  { id: 'setup-operations', number: 13, title: 'Operate, recover and troubleshoot' },
];

const DOWNLOAD_GROUPS = [
  {
    heading: 'Report',
    items: [
      { label: 'PDF report', path: 'nvidia/alertzero-customer-brief.pdf', external: true },
      { label: 'HTML and assets ZIP', path: 'nvidia/alertzero-customer-brief-html.zip', download: true },
    ],
  },
  {
    heading: 'Setup kit',
    items: [
      { label: 'Customer setup ZIP', path: 'nvidia/alertzero-customer-setup.zip', download: true },
    ],
  },
  {
    heading: 'Data and evidence',
    items: [
      { label: 'FILE-MANIFEST.json', path: 'nvidia/FILE-MANIFEST.json', download: true },
      { label: 'Public evidence scope', path: 'nvidia/data/in-product-screenshots.json', download: true },
      { label: 'Readable results JSON', path: 'nvidia/data/readable-results.json', download: true },
      { label: 'Measured workload and scenario data', path: 'nvidia/data/brief-data.json', download: true },
    ],
  },
];

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function headerClearance() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--euiFixedHeadersOffset').trim();
  const header = Number.parseFloat(raw) || 0;
  return header + 16;
}

let cancelPendingScrollCorrection = null;

export function scrollToId(id, { focus } = {}) {
  const target = document.getElementById(id);
  if (!target) return;
  cancelPendingScrollCorrection?.();
  const top = target.getBoundingClientRect().top + window.scrollY - headerClearance();
  window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  // Content above the target (lazy images, accordions) can resize while the scroll runs, so once the page
  // has stopped moving, check that the target is where it should be and correct it.
  let last = -1;
  let ticks = 0;
  let cancelled = false;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    window.clearInterval(settle);
    window.removeEventListener('wheel', cancel);
    window.removeEventListener('touchstart', cancel);
    window.removeEventListener('keydown', onScrollKey);
    if (cancelPendingScrollCorrection === cancel) cancelPendingScrollCorrection = null;
  };
  const onScrollKey = (event) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) cancel();
  };
  const settle = window.setInterval(() => {
    if (cancelled) return;
    ticks += 1;
    const moving = Math.abs(window.scrollY - last) > 1;
    last = window.scrollY;
    if (moving && ticks < 40) return;
    cancel();
    const el = document.getElementById(id);
    if (!el) return;
    const want = Math.max(0, el.getBoundingClientRect().top + window.scrollY - headerClearance());
    if (Math.abs(want - window.scrollY) > 8) window.scrollTo({ top: want, behavior: 'auto' });
  }, 150);
  cancelPendingScrollCorrection = cancel;
  window.addEventListener('wheel', cancel, { passive: true });
  window.addEventListener('touchstart', cancel, { passive: true });
  window.addEventListener('keydown', onScrollKey);
  const url = new URL(window.location.href);
  url.hash = id;
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  if (focus) {
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}

export function NvidiaHero({ titleRef }) {
  const { euiTheme } = useEuiTheme();
  return (
    <div
      css={css`
        position: relative;
        overflow: visible;
      `}
      data-hero="true"
      data-test-subj="nvidia-hero"
    >
      <HeroBackground variant="compact" />
      <header
        css={css`
          position: relative;
          z-index: 1;
          max-inline-size: 1200px;
          margin-inline: auto;
          padding-inline: 28px;
          padding-block: calc(var(--euiFixedHeadersOffset, 48px) + 38px) ${euiTheme.size.xl};
          text-align: center;
        `}
      >
        <h1
          ref={titleRef}
          tabIndex={-1}
          css={css`
            margin: 0;
            color: ${euiTheme.colors.textHeading};
            font-size: 40px;
            font-weight: 700;
            line-height: 48px;
            outline: none;
            &:focus-visible {
              outline: 2px solid ${euiTheme.colors.primary};
              outline-offset: 4px;
            }
          `}
        >
          NVIDIA NIM report
        </h1>
        <p
          css={css`
            max-inline-size: 780px;
            margin-inline: auto;
            margin-block: 10px 0;
            color: ${euiTheme.colors.textSubdued};
            font-size: 16px;
            line-height: 25px;
          `}
        >
          Reference architecture, measured performance, test results and setup guidance for AlertZero on NVIDIA NIM.
        </p>
        <p
          css={css`
            margin: ${euiTheme.size.s} 0 0;
            color: ${euiTheme.colors.textSubdued};
            font-size: 14px;
            line-height: 21px;
          `}
        >
          Evaluated by Elastic • Validated by NVIDIA
        </p>
        <EuiFlexGroup
          gutterSize="s"
          justifyContent="center"
          alignItems="center"
          wrap
          css={css`
            margin-top: ${euiTheme.size.l};
          `}
        >
          <EuiFlexItem grow={false}>
            <EuiButton
              fill
              iconType="external"
              iconSide="right"
              href={sitePath('nvidia/alertzero-customer-brief.pdf')}
              target="_blank"
              data-test-subj="nvidia-pdf"
            >
              PDF report
            </EuiButton>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton href={sitePath('nvidia/alertzero-customer-brief-html.zip')} download data-test-subj="nvidia-html-zip">
              Download assets
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </header>
    </div>
  );
}

const navButtonCss = (euiTheme, active) => css`
  appearance: none;
  display: block;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
  padding: 8px 0;
  font: inherit;
  font-size: 14.5px;
  line-height: 1.35;
  color: ${active ? euiTheme.colors.textPrimary : euiTheme.colors.textParagraph};
  font-weight: ${active
    ? euiTheme.font.weight.semiBold || euiTheme.font.weight.medium
    : euiTheme.font.weight.regular};
  ${active ? 'text-decoration: underline; text-underline-offset: 4px;' : ''}
  &:focus-visible {
    outline: 2px solid ${euiTheme.colors.primary};
    outline-offset: -2px;
    border-radius: ${euiTheme.border.radius.small};
  }
  &:hover {
    color: ${euiTheme.colors.textPrimary};
  }
`;

export function SideTrack({ activeId, activeStageId, onJump, onJumpStage }) {
  const { euiTheme } = useEuiTheme();
  const setupActive = activeId === 'sec-setup';

  return (
    <aside
      data-test-subj="nvidia-side-track"
      css={css`
        flex: 0 0 236px;
        width: 236px;
        position: sticky;
        top: calc(var(--euiFixedHeadersOffset, 0px) + 16px);
        align-self: flex-start;
        max-height: calc(100vh - var(--euiFixedHeadersOffset, 0px) - 32px);
        overflow-y: auto;
        padding-right: ${euiTheme.size.m};
      `}
    >
      <div
        css={css`
          font-size: 15px;
          font-weight: ${euiTheme.font.weight.semiBold || euiTheme.font.weight.medium};
          color: ${euiTheme.colors.textHeading};
          margin-bottom: ${euiTheme.size.s};
        `}
      >
        NVIDIA NIM report
      </div>
      <nav aria-label="On this page">
        <ul
          css={css`
            list-style: none;
            margin: 0;
            padding: 0;
          `}
        >
          {SIDE_NAV_ITEMS.map((item) => {
            const isActive = activeId === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => onJump(item.id)}
                  css={navButtonCss(euiTheme, isActive)}
                >
                  {item.title}
                </button>
                {item.id === 'sec-setup' && setupActive ? (
                  <ul
                    css={css`
                      list-style: none;
                      margin: 0 0 ${euiTheme.size.s};
                      padding: 4px 0 4px 22px;
                      border-left: 2px solid ${euiTheme.colors.primary};
                    `}
                  >
                    {SETUP_STAGES.map((stage) => {
                      const stageActive = activeStageId === stage.id;
                      return (
                        <li key={stage.id}>
                          <button
                            type="button"
                            aria-current={stageActive ? 'true' : undefined}
                            aria-label={`Stage ${stage.number}: ${stage.title}`}
                            onClick={() => onJumpStage(stage.id)}
                            css={css`
                              appearance: none;
                              display: grid;
                              grid-template-columns: 16px 1fr;
                              column-gap: 6px;
                              width: 100%;
                              border: none;
                              background: transparent;
                              text-align: left;
                              cursor: pointer;
                              padding: 4px 0;
                              font: inherit;
                              font-size: 12.5px;
                              line-height: 1.35;
                              color: ${stageActive ? euiTheme.colors.textPrimary : euiTheme.colors.textParagraph};
                              font-weight: ${stageActive
                                ? euiTheme.font.weight.semiBold || euiTheme.font.weight.medium
                                : euiTheme.font.weight.regular};
                              &:focus-visible {
                                outline: 2px solid ${euiTheme.colors.primary};
                                outline-offset: 2px;
                              }
                              &:hover {
                                color: ${euiTheme.colors.textPrimary};
                              }
                            `}
                          >
                            <span aria-hidden="true">{stage.number}</span>
                            <span>{stage.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </nav>
      <div
        css={css`
          margin-top: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        `}
      >
        <a
          href={sitePath('nvidia/alertzero-customer-brief.pdf')}
          target="_blank"
          rel="noopener noreferrer"
          css={css`
            font-size: 13.5px;
            color: ${euiTheme.colors.textParagraph};
            text-decoration-line: underline;
            text-decoration-style: dotted;
            text-underline-offset: 3px;
            &:focus-visible {
              outline: 2px solid ${euiTheme.colors.primary};
              outline-offset: 2px;
            }
          `}
        >
          PDF report ↗
        </a>
        <a
          href={sitePath('nvidia/alertzero-customer-brief-html.zip')}
          download
          css={css`
            font-size: 13.5px;
            color: ${euiTheme.colors.textParagraph};
            text-decoration-line: underline;
            text-decoration-style: dotted;
            text-underline-offset: 3px;
            &:focus-visible {
              outline: 2px solid ${euiTheme.colors.primary};
              outline-offset: 2px;
            }
          `}
        >
          Download assets
        </a>
      </div>
    </aside>
  );
}

export function BackToTop({ titleRef }) {
  const { euiTheme } = useEuiTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 480);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      data-test-subj="nvidia-back-to-top"
      aria-label="Back to top"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        titleRef.current?.focus({ preventScroll: true });
      }}
      css={css`
        position: fixed;
        right: 28px;
        bottom: 24px;
        z-index: ${euiTheme.levels.flyout};
        appearance: none;
        border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
        border-radius: 999px;
        padding: ${euiTheme.size.s} ${euiTheme.size.m};
        background: ${euiTheme.colors.backgroundBasePlain};
        color: ${euiTheme.colors.textParagraph};
        font: inherit;
        font-size: ${euiTheme.size.m};
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
        cursor: pointer;
        animation: nvidiaBackToTopIn 180ms ease-out;
        &:focus-visible {
          outline: 2px solid ${euiTheme.colors.primary};
          outline-offset: 2px;
        }
        @keyframes nvidiaBackToTopIn {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          animation: none;
        }
      `}
    >
      ↑ Back to top
    </button>
  );
}

export function DownloadsSection() {
  const { euiTheme } = useEuiTheme();
  return (
    <section id="sec-downloads" data-test-subj="nvidia-downloads">
      <div
        css={css`
          background: ${euiTheme.colors.backgroundBasePlain};
          border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
          border-radius: ${euiTheme.border.radius.panel};
          padding: ${euiTheme.size.l};
        `}
      >
        <div
          css={css`
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: ${euiTheme.size.xl} ${euiTheme.size.xxl};
          `}
        >
          {DOWNLOAD_GROUPS.map((group) => (
            <div key={group.heading}>
              <EuiTitle size="xxs">
                <h3>{group.heading}</h3>
              </EuiTitle>
              <ul
                css={css`
                  list-style: none;
                  margin: ${euiTheme.size.m} 0 0;
                  padding: 0;
                  display: flex;
                  flex-direction: column;
                  gap: ${euiTheme.size.m};
                `}
              >
                {group.items.map((item) => (
                  <li key={item.path}>
                    <EuiLink
                      href={sitePath(item.path)}
                      download={item.download || undefined}
                      target={item.external ? '_blank' : undefined}
                      rel={item.external ? 'noopener noreferrer' : undefined}
                      external={item.external || undefined}
                    >
                      {item.label}
                    </EuiLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function useSectionScrollSpy(sectionIds, enabled) {
  const [activeId, setActiveId] = useState(sectionIds[0]);

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const update = () => {
      // Small tolerance: a section jumped to sits at the scroll offset, give or take a pixel.
      const threshold = headerClearance() + 8;
      let current = sectionIds[0];
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= threshold) current = id;
      }
      setActiveId(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [enabled, sectionIds]);

  return activeId;
}

export function useSetupStageSpy(enabled) {
  const [activeStageId, setActiveStageId] = useState(SETUP_STAGES[0].id);

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const update = () => {
      const threshold = headerClearance();
      let current = SETUP_STAGES[0].id;
      // Prefer the stage marked on #sec-stage when using the stage viewer.
      const stageCard = document.getElementById('sec-stage');
      const marked = stageCard?.dataset?.stageId;
      if (marked && SETUP_STAGES.some((stage) => stage.id === marked)) {
        setActiveStageId(marked);
        return;
      }
      for (const stage of SETUP_STAGES) {
        const el = document.getElementById(stage.id);
        if (!el || el.hidden) continue;
        if (el.getBoundingClientRect().top <= threshold) current = stage.id;
      }
      setActiveStageId(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const stageCard = document.getElementById('sec-stage');
    const observer = stageCard
      ? new MutationObserver(update)
      : null;
    if (stageCard && observer) observer.observe(stageCard, { attributes: true, attributeFilter: ['data-stage-id'] });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [enabled]);

  return activeStageId;
}
