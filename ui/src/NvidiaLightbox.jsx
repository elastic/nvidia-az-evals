import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/react';
import {
  EuiAccordion,
  EuiButton,
  EuiButtonGroup,
  EuiButtonIcon,
  EuiCopy,
  EuiLink,
  EuiPortal,
  EuiText,
  EuiTitle,
  useEuiTheme,
} from '@elastic/eui';
import { sitePath } from './site';

export const LANES = ['NIM', 'Frontier'];
export const SIDE_BY_SIDE = 'side';
const CAPTION_PANEL_WIDTH = 360;

const TYPE_LABELS = {
  conversation: 'Investigation',
  workflow: 'Workflow',
  trace: 'Agent trace',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function typeLabel(type) {
  if (!type) return '';
  return TYPE_LABELS[type] || type.charAt(0).toUpperCase() + type.slice(1);
}

function captionTitle(caption) {
  if (!caption) return '';
  const first = caption.split(/(?<=\.)\s/)[0].trim();
  return first.length > 72 ? `${first.slice(0, 69).trimEnd()}…` : first;
}

function laneKey(lane) {
  return lane === 'Frontier' ? 'frontier' : 'nim';
}

/**
 * Pairs NIM and Frontier captures that share the same base id (lane marker removed).
 * `ad-nim-workflow` and `ad-frontier-workflow` become one screen with `nim` and `frontier`.
 */
export function groupScreenshotScreens(captures) {
  const screens = new Map();
  (captures || []).forEach((capture, order) => {
    if (!capture || !capture.id) return;
    const id = capture.id.replace(/-nim-/g, '-').replace(/-frontier-/g, '-');
    let screen = screens.get(id);
    if (!screen) {
      const worker = capture.worker || '';
      const kind = typeLabel(capture.type);
      const title = worker && kind ? `${worker} · ${kind}` : captionTitle(capture.caption) || id;
      const subtitle =
        capture.comparison_group && capture.comparison_group !== 'primary'
          ? capture.comparison_group.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
          : undefined;
      screen = { id, title, subtitle, worker, nim: null, frontier: null, order };
      screens.set(id, screen);
    }
    screen[laneKey(capture.lane)] = capture;
    if (!screen.worker && capture.worker) screen.worker = capture.worker;
  });
  return Array.from(screens.values())
    .sort((a, b) => a.order - b.order)
    .map(({ order, ...screen }) => screen);
}

function captureFor(screen, lane) {
  if (!screen) return null;
  return screen[laneKey(lane)] || null;
}

function availableLanes(screen) {
  return LANES.filter((lane) => captureFor(screen, lane));
}

function laneModeLabel(lane) {
  if (lane === SIDE_BY_SIDE) return 'NIM and Frontier';
  return lane;
}

function LaneDot({ lane, euiTheme }) {
  const color = lane === 'Frontier' ? euiTheme.colors.accent : euiTheme.colors.success;
  return (
    <span
      aria-hidden="true"
      css={css`
        display: inline-block;
        width: 8px;
        height: 8px;
        margin-inline-end: 6px;
        border-radius: 50%;
        vertical-align: middle;
        background: ${color};
      `}
    />
  );
}

function formatCaptured(capture) {
  if (!capture) return '—';
  const raw = capture.captured_at_local || capture.captured_at_utc || '';
  return raw.replace(/^Captured\s+/i, '') || '—';
}

function CaptureImage({ capture, zoom, onToggleZoom, euiTheme, darkPanel }) {
  const fit = zoom === 'fit';
  return (
    <div
      css={css`
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
        padding: ${euiTheme.size.m};
        background: ${darkPanel ? euiTheme.colors.backgroundBaseRecessed : 'transparent'};
        ${fit
          ? `display: flex; align-items: center; justify-content: center; overflow: hidden;`
          : `display: block; overflow: auto;`}
      `}
    >
      <img
        src={sitePath(`nvidia/${capture.asset}`)}
        alt={capture.caption || `${capture.lane} ${typeLabel(capture.type)}`}
        width={capture.width}
        height={capture.height}
        onClick={onToggleZoom}
        title={fit ? 'Click to view at 100%' : 'Click to fit to window'}
        css={css`
          display: block;
          cursor: ${fit ? 'zoom-in' : 'zoom-out'};
          border-radius: ${euiTheme.border.radius.small};
          background: ${euiTheme.colors.backgroundBasePlain};
          ${fit
            ? `max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain;`
            : `max-width: none; max-height: none; width: auto; height: auto; margin: 0 auto;`}
        `}
      />
    </div>
  );
}

function CaptionPanel({ capture, otherLane, onSwitchLane, provenanceKey, euiTheme }) {
  const kind = typeLabel(capture.type);
  const hasExecution = Boolean(capture.url);
  return (
    <aside
      aria-label={`${capture.lane} capture details`}
      css={css`
        flex: 0 0 ${CAPTION_PANEL_WIDTH}px;
        width: ${CAPTION_PANEL_WIDTH}px;
        overflow-y: auto;
        border-left: ${euiTheme.border.thin};
        background: ${euiTheme.colors.backgroundBasePlain};
        padding: ${euiTheme.size.l};
        display: flex;
        flex-direction: column;
        gap: ${euiTheme.size.m};
        @media (max-width: 900px) {
          flex-basis: auto;
          width: auto;
          border-left: none;
          border-top: ${euiTheme.border.thin};
          max-height: 40vh;
        }
      `}
    >
      <div>
        <EuiText size="xs" color="subdued">
          <strong
            css={css`
              letter-spacing: 0.06em;
              color: ${euiTheme.colors.textPrimary};
            `}
          >
            <LaneDot lane={capture.lane} euiTheme={euiTheme} />
            {capture.lane}
          </strong>
          {kind ? <span> · {kind}</span> : null}
        </EuiText>
        <EuiText size="s" css={css`margin-top: ${euiTheme.size.s}; color: ${euiTheme.colors.textParagraph};`}>
          <p css={css`margin: 0;`}>{capture.caption}</p>
        </EuiText>
      </div>

      <dl
        css={css`
          margin: 0;
          display: grid;
          grid-template-columns: max-content 1fr;
          column-gap: ${euiTheme.size.m};
          row-gap: ${euiTheme.size.xs};
          font-size: ${euiTheme.font.scale.s}rem;
          dt {
            color: ${euiTheme.colors.textSubdued};
          }
          dd {
            margin: 0;
            color: ${euiTheme.colors.textParagraph};
            overflow-wrap: anywhere;
          }
        `}
      >
        <dt>Record id</dt>
        <dd>
          <code>{capture.case_id || '—'}</code>
        </dd>
        <dt>Captured</dt>
        <dd title={capture.captured_at_utc ? `${capture.captured_at_utc} (UTC)` : undefined}>
          {capture.captured_at_local || capture.captured_at_utc || '—'}
        </dd>
        {capture.execution_id ? (
          <>
            <dt>Execution</dt>
            <dd>
              <code>{capture.execution_id}</code>
            </dd>
          </>
        ) : null}
        {capture.conversation_id ? (
          <>
            <dt>Conversation</dt>
            <dd>
              <code>{capture.conversation_id}</code>
            </dd>
          </>
        ) : null}
      </dl>

      <EuiAccordion
        key={`provenance-${capture.id}-${provenanceKey}`}
        id={`provenance-${capture.id}-${provenanceKey}`}
        buttonContent="Provenance"
        paddingSize="s"
        initialIsOpen={false}
        css={css`
          border-top: ${euiTheme.border.thin};
          padding-top: ${euiTheme.size.s};
        `}
      >
        <EuiText size="xs" color="subdued">
          <p css={css`margin: 0 0 ${euiTheme.size.xs};`}>SHA-256 of the saved image</p>
        </EuiText>
        <div
          css={css`
            display: flex;
            align-items: flex-start;
            gap: ${euiTheme.size.s};
          `}
        >
          <code
            css={css`
              flex: 1 1 auto;
              font-size: ${euiTheme.font.scale.xs}rem;
              overflow-wrap: anywhere;
              color: ${euiTheme.colors.textParagraph};
            `}
          >
            {capture.sha256 || '—'}
          </code>
          {capture.sha256 ? (
            <EuiCopy textToCopy={capture.sha256} afterMessage="Copied">
              {(copy) => (
                <EuiButtonIcon
                  iconType="copy"
                  size="xs"
                  color="text"
                  aria-label="Copy SHA-256"
                  onClick={copy}
                />
              )}
            </EuiCopy>
          ) : null}
        </div>
        {capture.asset ? (
          <EuiText size="xs" color="subdued" css={css`margin-top: ${euiTheme.size.s};`}>
            <code>{capture.asset}</code>
            {capture.bytes ? <span> · {Math.round(capture.bytes / 1024)} KB</span> : null}
            {capture.width && capture.height ? (
              <span>
                {' '}
                · {capture.width}×{capture.height}
              </span>
            ) : null}
          </EuiText>
        ) : null}
      </EuiAccordion>

      <div
        css={css`
          margin-top: auto;
          display: flex;
          flex-direction: column;
          gap: ${euiTheme.size.s};
          padding-top: ${euiTheme.size.s};
          border-top: ${euiTheme.border.thin};
        `}
      >
        {otherLane ? (
          <EuiButton size="s" fill={false} iconType="sortRight" onClick={() => onSwitchLane(otherLane)}>
            Switch to {otherLane}
          </EuiButton>
        ) : null}
        {hasExecution ? (
          <>
            <EuiLink href={capture.url} target="_blank" rel="noopener noreferrer" external>
              Open saved execution
            </EuiLink>
            <EuiText size="xs" color="subdued">
              <p css={css`margin: 0;`}>
                Opens the read-only view in the test deployment. Requires access to that deployment; the screenshot
                above is the archived evidence if you cannot sign in.
              </p>
            </EuiText>
          </>
        ) : null}
      </div>
    </aside>
  );
}

function SideBySide({ screen, euiTheme }) {
  return (
    <div
      css={css`
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
        padding: ${euiTheme.size.m};
        overflow: auto;
        @media (max-width: 900px) {
          grid-template-columns: 1fr;
        }
      `}
    >
      {LANES.map((lane) => {
        const capture = captureFor(screen, lane);
        return (
          <figure
            key={lane}
            css={css`
              margin: 0;
              min-width: 0;
              min-height: 0;
              display: flex;
              flex-direction: column;
              gap: ${euiTheme.size.s};
            `}
          >
            <div
              css={css`
                flex: 1 1 auto;
                min-height: 180px;
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                border-radius: ${euiTheme.border.radius.panel};
                background: ${euiTheme.colors.backgroundBaseRecessed};
                border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
              `}
            >
              {capture ? (
                <img
                  src={sitePath(`nvidia/${capture.asset}`)}
                  alt={capture.caption || `${lane} capture`}
                  width={capture.width}
                  height={capture.height}
                  css={css`
                    display: block;
                    max-width: 100%;
                    max-height: 100%;
                    width: auto;
                    height: auto;
                    object-fit: contain;
                  `}
                />
              ) : (
                <EuiText size="s" color="subdued">
                  <p>No {lane} capture for this screen.</p>
                </EuiText>
              )}
            </div>
            <figcaption
              css={css`
                margin: 0;
              `}
            >
              <EuiText size="xs">
                <p
                  css={css`
                    margin: 0 0 ${euiTheme.size.xs};
                    color: ${euiTheme.colors.textSubdued};
                  `}
                >
                  <LaneDot lane={lane} euiTheme={euiTheme} />
                  <strong css={css`color: ${euiTheme.colors.textParagraph};`}>{lane}</strong>
                  <span> · captured {formatCaptured(capture)}</span>
                </p>
                <p
                  css={css`
                    margin: 0;
                    color: ${euiTheme.colors.textParagraph};
                  `}
                >
                  {capture ? capture.caption : '—'}
                </p>
              </EuiText>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function Filmstrip({ screens, screenIndex, lane, onSelect, euiTheme }) {
  const activeRef = useRef(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [screenIndex]);

  const thumbLane = lane === 'Frontier' ? 'Frontier' : 'NIM';

  return (
    <nav
      aria-label="Screens"
      css={css`
        flex: 0 0 auto;
        display: flex;
        gap: ${euiTheme.size.s};
        padding: ${euiTheme.size.s} ${euiTheme.size.m};
        overflow-x: auto;
        border-top: ${euiTheme.border.thin};
        background: ${euiTheme.colors.backgroundBaseRecessed};
      `}
    >
      {screens.map((screen, i) => {
        const capture = captureFor(screen, thumbLane) || screen.nim || screen.frontier;
        const active = i === screenIndex;
        return (
          <button
            key={screen.id}
            type="button"
            ref={active ? activeRef : null}
            aria-label={`${i + 1} of ${screens.length}: ${screen.title}`}
            aria-current={active ? 'true' : undefined}
            onClick={() => onSelect(i)}
            css={css`
              flex: 0 0 auto;
              width: 88px;
              padding: 0;
              border: 2px solid ${active ? euiTheme.colors.textGhost || euiTheme.colors.textInverse : 'transparent'};
              border-radius: ${euiTheme.border.radius.small};
              background: ${euiTheme.colors.backgroundBaseSubdued};
              cursor: pointer;
              overflow: hidden;
              opacity: ${active ? 1 : 0.45};
              &:hover,
              &:focus-visible {
                opacity: 1;
                outline: none;
              }
              &:focus-visible {
                box-shadow: 0 0 0 2px ${euiTheme.colors.primary};
              }
            `}
          >
            {capture ? (
              <img
                src={sitePath(`nvidia/${capture.asset}`)}
                alt=""
                loading="lazy"
                css={css`
                  display: block;
                  width: 100%;
                  height: 56px;
                  object-fit: cover;
                  object-position: top;
                `}
              />
            ) : (
              <div css={css`height: 56px;`} />
            )}
            <span
              css={css`
                display: block;
                padding: ${euiTheme.size.xxs} ${euiTheme.size.xs};
                font-size: ${euiTheme.font.scale.xxs}rem;
                color: ${euiTheme.colors.textSubdued};
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
              `}
            >
              {screen.title}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {Array} props.screens
 * @param {number} props.screenIndex
 * @param {(i: number) => void} props.onScreenIndex
 * @param {React.RefObject} props.returnFocusRef
 * @param {'NIM'|'Frontier'|'side'} [props.initialLane]
 * @param {(screen: object) => void} [props.onScreenChange]
 */
export function NvidiaLightbox({
  open,
  onClose,
  screens,
  screenIndex,
  onScreenIndex,
  returnFocusRef,
  initialLane = 'NIM',
  onScreenChange,
}) {
  const { euiTheme } = useEuiTheme();
  const dialogRef = useRef(null);
  const [lane, setLane] = useState(initialLane);
  const [zoom, setZoom] = useState('fit');
  const [provenanceKey, setProvenanceKey] = useState(0);
  const wasOpen = useRef(false);
  const openGeneration = useRef(0);

  const total = screens ? screens.length : 0;
  const index = Math.min(Math.max(screenIndex || 0, 0), Math.max(total - 1, 0));
  const screen = total ? screens[index] : null;
  const lanes = useMemo(() => availableLanes(screen), [screen]);

  // Keep the lane mode when browsing; only fall back if the chosen single lane is missing.
  const effectiveLane =
    lane === SIDE_BY_SIDE
      ? lanes.length >= 2
        ? SIDE_BY_SIDE
        : lanes[0] || 'NIM'
      : lanes.includes(lane)
        ? lane
        : lanes[0] || 'NIM';
  const capture = effectiveLane === SIDE_BY_SIDE ? null : captureFor(screen, effectiveLane);
  const otherLane = effectiveLane === SIDE_BY_SIDE ? null : lanes.find((l) => l !== effectiveLane) || null;
  const isSideBySide = effectiveLane === SIDE_BY_SIDE;

  const goTo = useCallback(
    (next) => {
      if (!total) return;
      if (next < 0 || next >= total) return;
      if (next !== index) {
        setProvenanceKey((k) => k + 1);
        onScreenIndex(next);
      }
    },
    [index, onScreenIndex, total],
  );

  const close = useCallback(() => {
    onClose();
  }, [onClose]);

  const setDialogRef = useCallback((node) => {
    dialogRef.current = node;
    if (node) node.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (open) {
      wasOpen.current = true;
      openGeneration.current += 1;
      setZoom('fit');
      setProvenanceKey(0);
      setLane(initialLane === SIDE_BY_SIDE || LANES.includes(initialLane) ? initialLane : 'NIM');
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      const el = returnFocusRef?.current;
      if (el && typeof el.focus === 'function') el.focus();
    }
    return undefined;
  }, [open, returnFocusRef, initialLane]);

  useEffect(() => {
    if (!open || !screen) return;
    onScreenChange?.(screen);
  }, [open, screen, onScreenChange]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      switch (event.key) {
        case 'Escape':
          event.preventDefault();
          close();
          break;
        case 'ArrowLeft':
          if (typing) return;
          event.preventDefault();
          goTo(index - 1);
          break;
        case 'ArrowRight':
          if (typing) return;
          event.preventDefault();
          goTo(index + 1);
          break;
        case 'Tab': {
          const root = dialogRef.current;
          if (!root) return;
          const focusable = Array.from(root.querySelectorAll(FOCUSABLE)).filter(
            (el) => el.offsetParent !== null || el === document.activeElement,
          );
          if (!focusable.length) {
            event.preventDefault();
            root.focus();
            return;
          }
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = document.activeElement;
          if (event.shiftKey && (active === first || active === root || !root.contains(active))) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && (active === last || !root.contains(active))) {
            event.preventDefault();
            first.focus();
          }
          break;
        }
        case 'f':
        case 'F':
          if (isSideBySide) return;
          event.preventDefault();
          setZoom((z) => (z === 'fit' ? 'actual' : 'fit'));
          break;
        default:
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, index, goTo, close, isSideBySide]);

  if (!open || !screen) return null;

  const titleId = 'nvidia-lightbox-title';
  const toggleZoom = () => {
    if (isSideBySide) return;
    setZoom((z) => (z === 'fit' ? 'actual' : 'fit'));
  };
  const onBackdropMouseDown = (event) => {
    if (event.button !== 0) return;
    if (event.target.closest('img, button, a, figure')) return;
    close();
  };

  const laneOptions = [
    ...LANES.map((l) => ({
      id: l,
      label: (
        <span>
          <LaneDot lane={l} euiTheme={euiTheme} />
          {l}
        </span>
      ),
      isDisabled: !lanes.includes(l),
    })),
    { id: SIDE_BY_SIDE, label: 'Side by side', isDisabled: lanes.length < 2 },
  ];

  const iconButtonCss = css`
    background: ${euiTheme.colors.backgroundBasePlain};
    border: ${euiTheme.border.thin};
    box-shadow: 0 ${euiTheme.size.xxs} ${euiTheme.size.s} rgba(0, 0, 0, 0.2);
    &[disabled] {
      opacity: 0.35;
      cursor: not-allowed;
    }
  `;

  return (
    <EuiPortal>
      <div
        css={css`
          position: fixed;
          inset: 0;
          z-index: ${euiTheme.levels.modal};
          background: rgba(0, 0, 0, 0.6);
          display: flex;
          align-items: stretch;
          justify-content: stretch;
        `}
      >
        <div
          ref={setDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          css={css`
            flex: 1 1 auto;
            min-width: 0;
            display: flex;
            flex-direction: column;
            background: ${euiTheme.colors.backgroundBaseSubdued};
            color: ${euiTheme.colors.textParagraph};
            outline: none;
          `}
        >
          <header
            css={css`
              flex: 0 0 auto;
              display: flex;
              align-items: center;
              gap: ${euiTheme.size.m};
              padding: ${euiTheme.size.s} ${euiTheme.size.m};
              border-bottom: ${euiTheme.border.thin};
              background: ${euiTheme.colors.backgroundBasePlain};
            `}
          >
            <div css={css`flex: 1 1 auto; min-width: 0;`}>
              <EuiTitle size="xs">
                <h2
                  id={titleId}
                  css={css`
                    margin: 0;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    color: ${euiTheme.colors.textHeading};
                  `}
                >
                  {screen.title}
                </h2>
              </EuiTitle>
              <EuiText size="xs" color="subdued">
                <span>
                  Screen {index + 1} of {total} · {laneModeLabel(effectiveLane)}
                  {screen.subtitle ? ` · ${screen.subtitle}` : ''}
                </span>
              </EuiText>
            </div>
            <EuiButtonGroup
              legend="Lane"
              buttonSize="compressed"
              idSelected={effectiveLane}
              onChange={(id) => setLane(id)}
              options={laneOptions}
            />
            {!isSideBySide ? (
              <EuiButtonGroup
                legend="Zoom"
                buttonSize="compressed"
                idSelected={zoom}
                onChange={(id) => setZoom(id)}
                options={[
                  { id: 'fit', label: 'Fit' },
                  { id: 'actual', label: '100%' },
                ]}
              />
            ) : null}
            <EuiButtonIcon iconType="cross" color="text" aria-label="Close screenshot viewer" onClick={close} />
          </header>

          <div
            css={css`
              flex: 1 1 auto;
              min-height: 0;
              display: flex;
              align-items: stretch;
              @media (max-width: 900px) {
                flex-direction: column;
              }
            `}
          >
            <div
              onMouseDown={onBackdropMouseDown}
              css={css`
                flex: 1 1 auto;
                min-width: 0;
                min-height: 0;
                position: relative;
                display: flex;
                align-items: stretch;
              `}
            >
              {isSideBySide ? (
                <SideBySide screen={screen} euiTheme={euiTheme} />
              ) : capture ? (
                <CaptureImage
                  capture={capture}
                  zoom={zoom}
                  onToggleZoom={toggleZoom}
                  euiTheme={euiTheme}
                  darkPanel
                />
              ) : (
                <EuiText size="s" color="subdued" css={css`margin: auto;`}>
                  <p>No capture available for this screen.</p>
                </EuiText>
              )}

              {total > 1 ? (
                <>
                  <EuiButtonIcon
                    iconType="sortLeft"
                    display="base"
                    size="m"
                    color="text"
                    aria-label="Previous screen"
                    disabled={index <= 0}
                    onClick={() => goTo(index - 1)}
                    css={css`
                      ${iconButtonCss};
                      position: absolute;
                      left: ${euiTheme.size.m};
                      top: 50%;
                      transform: translateY(-50%);
                    `}
                  />
                  <EuiButtonIcon
                    iconType="sortRight"
                    display="base"
                    size="m"
                    color="text"
                    aria-label="Next screen"
                    disabled={index >= total - 1}
                    onClick={() => goTo(index + 1)}
                    css={css`
                      ${iconButtonCss};
                      position: absolute;
                      right: ${euiTheme.size.m};
                      top: 50%;
                      transform: translateY(-50%);
                    `}
                  />
                </>
              ) : null}
            </div>

            {!isSideBySide && capture ? (
              <CaptionPanel
                capture={capture}
                otherLane={otherLane}
                onSwitchLane={setLane}
                provenanceKey={provenanceKey}
                euiTheme={euiTheme}
              />
            ) : null}
          </div>

          <Filmstrip screens={screens} screenIndex={index} lane={effectiveLane} onSelect={goTo} euiTheme={euiTheme} />
        </div>
      </div>
    </EuiPortal>
  );
}

export default NvidiaLightbox;
