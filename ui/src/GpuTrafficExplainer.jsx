import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { css, keyframes } from '@emotion/react';
import {
  EuiAccordion,
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiCode,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiScreenReaderOnly,
  EuiSpacer,
  EuiText,
  EuiTitle,
  useEuiTheme,
} from '@elastic/eui';
import { sitePath } from './site';
import { scrollToId } from './nvidiaChrome';
import { readTrafficSelection, trafficQuery } from './trafficLocation';

const ANIMATE_QUEUE_KEY = '__nvidiaAnimateDeploymentQueue';
const EXPLAINER_TITLE_ID = 'gpu-traffic-explainer-title';

/** Queue animate calls until GpuTrafficExplainer mounts. */
if (typeof window !== 'undefined') {
  window.__nvidiaAnimateDeployment = (profile) => {
    window[ANIMATE_QUEUE_KEY] = profile;
  };
}

/*
 * EUI port of nvidia/assets/alertzero-gpu-traffic.fragment.html.
 * Profiles, modes, particle timing, status strings and captions are copied from the
 * fragment verbatim; only the chrome is rebuilt with EUI. Call colours stay on the
 * --viz-series-1 / --viz-series-2 custom properties that the parent sets.
 */

// ---------------------------------------------------------------------------
// Data (verbatim from the fragment)
// ---------------------------------------------------------------------------

const PROFILES = {
  super2: { gpus: 2, replicas: 2, tp: 1, model: 'Super 120B', endpoint: 'profile endpoint' },
  ultra4: { gpus: 4, replicas: 1, tp: 4, model: 'Ultra 550B', endpoint: 'profile endpoint' },
  ultra8: { gpus: 8, replicas: 2, tp: 4, model: 'Ultra 550B', endpoint: 'nim-alertzero' },
};
const PROFILE_ORDER = ['super2', 'ultra4', 'ultra8'];
// The report's calculator uses `ultra8batch` for the second eight-GPU priority; same topology.
const PROFILE_ALIASES = { ultra8batch: 'ultra8' };

const MODES = {
  single: { end: 9.2, requests: [{ id: 1, replica: 0, start: 0.3, begin: 2.3, finish: 6.4 }] },
  concurrent: {
    end: 10.3,
    requests: [
      { id: 1, replica: 0, start: 0.3, begin: 2.3, finish: 6.7 },
      { id: 2, replica: 1, start: 1.5, begin: 3.5, finish: 7.9 },
    ],
  },
  cache: {
    end: 13,
    requests: [
      { id: 1, replica: 0, start: 0.3, begin: 2.3, finish: 4.7 },
      { id: 2, replica: 0, start: 6, begin: 8, finish: 10.5 },
    ],
  },
};
const MODE_OPTIONS = [
  { id: 'single', label: 'One call' },
  { id: 'concurrent', label: 'Overlapping calls' },
  { id: 'cache', label: 'Shared prompt prefix' },
];

const TOKEN_FIRST_OFFSET = 0.65;
const TOKEN_INTERVAL = 0.5;
const TOKEN_TRAVEL = 1.7;

const NOTES = [
  'The five- and ten-pipeline observations share the eight-GPU topology.',
  'Pipeline admission differs from model-request concurrency.',
  'The historical two-GPU arm uses the smaller Super model.',
  'This topology animation does not establish hardware scaling or node capacity.',
];

const EVIDENCE_SOURCES = [
  {
    badge: 'NIM',
    title: 'Native workflow evidence',
    text: 'original NIM lane on the restored 8-GPU baseline; DGX-only routing.',
  },
  {
    badge: 'Frontier',
    title: 'Separate frontier route',
    text: 'isolated Elastic test space → deployment frontier tier; Astra Pro primary. All six workers use this tier.',
  },
];

// ---------------------------------------------------------------------------
// Pure helpers (same maths as the fragment)
// ---------------------------------------------------------------------------

function requestsFor(scenario, profile) {
  return MODES[scenario].requests.map((r) => ({ ...r, replica: PROFILES[profile].replicas === 1 ? 0 : r.replica }));
}

function profileNote(profile) {
  return profile === 'super2'
    ? 'Super 120B is a different model. Topology and timing here do not compare measured performance or native-workflow qualification.'
    : 'Topology only · illustrative timing does not compare model quality or measured performance.';
}

function modeDescription(scenario, profile) {
  const config = PROFILES[profile];
  if (scenario === 'concurrent') {
    return config.replicas === 1
      ? 'Two overlapping calls can share the same replica through batching.'
      : 'Two overlapping calls can be placed on different replicas.';
  }
  if (scenario === 'cache') return 'Two calls share an eligible prompt prefix.';
  return `One inference call uses one complete ${config.tp === 1 ? 'single-GPU' : 'four-GPU'} model replica.`;
}

function currentDetail(t, scenario, profile, requests, active) {
  const config = PROFILES[profile];
  const ready = config.replicas === 1 ? 'the model replica remains loaded' : 'both model replicas remain loaded';
  if (t >= MODES[scenario].end) {
    return scenario === 'cache'
      ? 'Both calls used Replica A; reusable prefixes can influence placement.'
      : `${scenario === 'concurrent' ? 'Both calls' : 'Call'} complete · ${ready}.`;
  }
  if (active.length === 2) {
    return config.replicas === 1
      ? 'Two calls share one TP4 replica through batching · four GPUs compute.'
      : `Example placement: one call per replica · all ${config.gpus} GPUs compute together.`;
  }
  if (active.length === 1) {
    const r = active[0];
    if (scenario === 'cache' && r.id === 2) return 'Call 2 reuses an eligible prefix on A; GPU generation still runs.';
    return `Call ${r.id} · Replica ${r.replica === 0 ? 'A' : 'B'} generates and streams tokens using ${
      config.tp === 1 ? 'its GPU' : 'its four GPUs'
    }.`;
  }
  if (scenario === 'cache' && t > 4.7 && t < 6) {
    return `A retains an eligible prompt prefix · ${config.replicas === 1 ? 'the replica is' : 'both replicas are'} ready.`;
  }
  if (requests.some((r) => t >= r.start && t < r.begin)) {
    return scenario === 'cache' && t > 6
      ? 'Cache locality favours A in this example; load can change the choice.'
      : 'Inference call → connector → secure ingress → cache-aware router.';
  }
  if (requests.some((r) => t >= r.finish && t < r.finish + 2)) return 'Final streamed tokens return through the same serving path.';
  return modeDescription(scenario, profile);
}

function deploymentLabel(profile) {
  const config = PROFILES[profile];
  return {
    gpus: `${config.gpus} GPUs`,
    model: config.model,
    replicas: `${config.replicas === 1 ? 'One' : 'Two'} TP${config.tp} replica${config.replicas === 1 ? '' : 's'}`,
  };
}

// --- polyline geometry -------------------------------------------------------

function segmentLength([x0, y0], [x1, y1]) {
  return Math.hypot(x1 - x0, y1 - y0);
}

function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += segmentLength(points[i - 1], points[i]);
  return total;
}

function pointAtLength(points, length) {
  let remaining = Math.max(0, length);
  for (let i = 1; i < points.length; i += 1) {
    const len = segmentLength(points[i - 1], points[i]);
    if (remaining <= len || i === points.length - 1) {
      const ratio = len === 0 ? 0 : Math.min(1, remaining / len);
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      return { x: x0 + (x1 - x0) * ratio, y: y0 + (y1 - y0) * ratio };
    }
    remaining -= len;
  }
  const [x, y] = points[0];
  return { x, y };
}

/** Same walk as the fragment's point(): progress across the concatenated lanes. */
function pointOnLanes(lanes, progress, reverse = false) {
  const ordered = reverse ? [...lanes].reverse() : lanes;
  const lengths = ordered.map(polylineLength);
  let target = progress * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ordered.length; i += 1) {
    if (target <= lengths[i] || i === ordered.length - 1) {
      const along = Math.min(target, lengths[i]);
      return pointAtLength(ordered[i], reverse ? lengths[i] - along : along);
    }
    target -= lengths[i];
  }
  return pointAtLength(ordered[0], 0);
}

/** Parallel offset of an axis-aligned polyline; positive d is the traveller's right-hand side. */
function offsetPolyline(points, d) {
  if (points.length < 2) return points;
  const lines = [];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const len = segmentLength(points[i - 1], points[i]) || 1;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    lines.push({ a: [x0 + nx * d, y0 + ny * d], b: [x1 + nx * d, y1 + ny * d] });
  }
  const result = [lines[0].a];
  for (let i = 1; i < lines.length; i += 1) {
    const p = lines[i - 1];
    const q = lines[i];
    const r = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
    const s = [q.b[0] - q.a[0], q.b[1] - q.a[1]];
    const denom = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(denom) < 1e-6) {
      result.push([(p.b[0] + q.a[0]) / 2, (p.b[1] + q.a[1]) / 2]);
    } else {
      const qp = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
      const u = (qp[0] * s[1] - qp[1] * s[0]) / denom;
      result.push([p.a[0] + r[0] * u, p.a[1] + r[1] * u]);
    }
  }
  result.push(lines[lines.length - 1].b);
  return result;
}

function toPath(points) {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

const LANE_OFFSET = 4;
const LANE_GAP = 6;

/** Centre line between two rects plus the two lanes (call on the left of travel, tokens on the right). */
function hop(a, b, { mid } = {}) {
  let centre;
  if (b.left >= a.right - 1) {
    const y = (a.top + a.bottom) / 2;
    centre = [
      [a.right + LANE_GAP, y],
      [b.left - LANE_GAP, y],
    ];
  } else {
    const ax = (a.left + a.right) / 2;
    const bx = (b.left + b.right) / 2;
    const y0 = a.bottom + LANE_GAP;
    const y1 = b.top - LANE_GAP;
    if (Math.abs(ax - bx) < 1) {
      centre = [
        [ax, y0],
        [ax, y1],
      ];
    } else {
      const elbow = mid ?? (y0 + y1) / 2;
      centre = [
        [ax, y0],
        [ax, elbow],
        [bx, elbow],
        [bx, y1],
      ];
    }
  }
  return { call: offsetPolyline(centre, -LANE_OFFSET), token: offsetPolyline(centre, LANE_OFFSET) };
}

// ---------------------------------------------------------------------------
// Styling
// ---------------------------------------------------------------------------

const STACK_BREAKPOINT = '900px';
const DIAGRAM_NARROW_WIDTH = 600;

const pulse = keyframes`
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  50% { box-shadow: 0 0 0 3px var(--gpu-pulse); }
`;

function useStyles(fullscreen = false) {
  const { euiTheme } = useEuiTheme();
  const colors = euiTheme.colors;
  return useMemo(() => {
    const cardBase = css`
      position: relative;
      background: ${colors.backgroundBasePlain};
      border: ${euiTheme.border.width.thin} solid ${colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      transition: box-shadow ${euiTheme.animation.fast} ${euiTheme.animation.resistance},
        background-color ${euiTheme.animation.fast} ${euiTheme.animation.resistance};
    `;
    const gpuPulse = css`
      animation: ${pulse} 1.6s ease-in-out infinite;
      @media (prefers-reduced-motion: reduce) {
        animation: none;
      }
    `;
    const cardActive = css`
      box-shadow: 0 0 0 ${euiTheme.border.width.thin} ${colors.primary}, 0 0 0 3px ${colors.backgroundLightPrimary};
    `;
    return {
      header: css`
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: ${euiTheme.size.m};
      `,
      headerCopy: css`
        flex: 1 1 360px;
        min-width: 0;
      `,
      headerActions: css`
        display: flex;
        align-items: center;
        gap: ${euiTheme.size.s};
        flex: 0 0 auto;
      `,
      deploymentGrid: css`
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: ${euiTheme.size.m};
        @media (max-width: ${STACK_BREAKPOINT}) {
          grid-template-columns: minmax(0, 1fr);
        }
      `,
      deploymentCard: (selected) => css`
        appearance: none;
        display: block;
        width: 100%;
        text-align: left;
        cursor: pointer;
        font: inherit;
        color: ${colors.textParagraph};
        padding: 14px ${euiTheme.size.base};
        background: ${selected ? colors.backgroundBasePrimary : colors.backgroundBasePlain};
        border: ${euiTheme.border.width.thin} solid ${selected ? colors.borderStrongPrimary : colors.borderBasePlain};
        box-shadow: ${selected ? `0 0 0 1px ${colors.borderStrongPrimary}` : 'none'};
        border-radius: ${euiTheme.border.radius.panel};
        transition: border-color ${euiTheme.animation.fast} ${euiTheme.animation.resistance},
          background-color ${euiTheme.animation.fast} ${euiTheme.animation.resistance};
        &:hover {
          border-color: ${selected ? colors.borderStrongPrimary : colors.borderStrongText};
        }
        &:focus-visible {
          outline: 2px solid ${colors.primary};
          outline-offset: 2px;
        }
      `,
      deploymentCopy: css`
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        font-size: ${euiTheme.base * 0.875}px;
        line-height: 1.4;
      `,
      deploymentTitle: css`
        margin: 0;
        font-weight: ${euiTheme.font.weight.bold};
        color: ${colors.textHeading};
      `,
      deploymentName: css`
        display: block;
        font-size: 18px;
        line-height: 26px;
        font-weight: ${euiTheme.font.weight.bold};
        color: ${colors.textHeading};
      `,
      deploymentMeta: css`
        margin: 0;
        color: ${colors.textParagraph};
      `,
      deploymentSub: css`
        margin: 0;
        font-size: ${euiTheme.base * 0.75}px;
        color: ${colors.textSubdued};
      `,
      controlsRow: css`
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: ${euiTheme.size.m};
      `,
      chips: css`
        display: flex;
        flex-wrap: wrap;
        gap: ${euiTheme.size.s};
      `,
      chip: css`
        font-variant-numeric: tabular-nums;
      `,
      chipValue: css`
        margin-left: ${euiTheme.size.xs};
        font-weight: ${euiTheme.font.weight.semiBold};
        color: ${colors.textHeading};
      `,
      diagram: css`
        position: relative;
      `,
      overlay: css`
        position: absolute;
        inset: 0;
        overflow: visible;
        pointer-events: none;
      `,
      topRow: (narrow) => css`
        display: flex;
        flex-direction: ${narrow ? 'column' : 'row'};
        align-items: ${narrow ? 'center' : 'stretch'};
        justify-content: space-between;
      `,
      topSpacer: (narrow) => css`
        flex: ${narrow ? '0 0 44px' : '1 1 56px'};
        min-width: ${narrow ? 0 : '48px'};
        min-height: ${narrow ? '44px' : 0};
      `,
      verticalGap: css`
        height: ${fullscreen ? '24px' : '44px'};
      `,
      nodeCard: (active, narrow) => css`
        ${cardBase};
        ${active ? cardActive : ''};
        flex: ${narrow ? '0 0 auto' : '0 1 210px'};
        width: ${narrow ? 'min(100%, 260px)' : 'auto'};
        min-width: ${narrow ? 0 : '150px'};
        padding: ${euiTheme.size.s} ${euiTheme.size.m};
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: ${euiTheme.size.xs};
      `,
      nodeTitle: css`
        margin: 0;
        font-weight: ${euiTheme.font.weight.medium};
        color: ${colors.textHeading};
      `,
      nodeSub: css`
        margin: 0;
        color: ${colors.textSubdued};
      `,
      nimLabel: css`
        display: flex;
        align-items: center;
        gap: ${euiTheme.size.s};
        /* Keep clear of the centre lane that drops from Secure ingress to the router. */
        max-width: calc(50% - ${euiTheme.size.l});
        margin: 0 0 ${fullscreen ? euiTheme.size.s : euiTheme.size.m};
        font-weight: ${euiTheme.font.weight.medium};
        color: ${colors.textHeading};
      `,
      routerRow: css`
        display: flex;
        justify-content: center;
      `,
      routerCard: (active) => css`
        ${cardBase};
        ${active ? cardActive : ''};
        width: min(100%, 200px);
        padding: ${euiTheme.size.s} ${euiTheme.size.m};
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: ${euiTheme.size.xs};
      `,
      replicaRow: css`
        display: flex;
        flex-wrap: nowrap;
        justify-content: center;
        gap: ${euiTheme.size.m};
      `,
      replicaCard: (active, color) => css`
        ${cardBase};
        ${active ? cardActive : ''};
        flex: 1 1 0;
        min-width: 0;
        max-width: 560px;
        padding: ${fullscreen ? euiTheme.size.s : euiTheme.size.m};
        background: ${color ? `color-mix(in srgb, ${color} 7%, ${colors.backgroundBasePlain})` : colors.backgroundBasePlain};
      `,
      replicaHeader: css`
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: ${euiTheme.size.s};
        margin-bottom: ${fullscreen ? euiTheme.size.xs : euiTheme.size.s};
      `,
      replicaTitle: css`
        font-weight: ${euiTheme.font.weight.medium};
        color: ${colors.textHeading};
        display: inline-flex;
        align-items: center;
        gap: ${euiTheme.size.xs};
      `,
      statusChip: css`
        display: inline-block;
        max-width: 100%;
        margin-left: auto;
        padding: 1px ${euiTheme.size.s};
        border-radius: ${euiTheme.border.radius.small};
        border: ${euiTheme.border.width.thin} solid ${colors.borderBaseSubdued};
        color: ${colors.textSubdued};
        white-space: normal;
      `,
      gpuGrid: (columns) => css`
        display: grid;
        grid-template-columns: repeat(${columns}, minmax(0, 1fr));
        gap: ${euiTheme.size.xs};
      `,
      gpuCell: (color, animate, warm) => css`
        position: relative;
        min-height: 48px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        padding: ${euiTheme.size.xs};
        border-radius: ${euiTheme.border.radius.small};
        background: ${color ? `color-mix(in srgb, ${color} 24%, ${colors.backgroundBasePlain})` : colors.backgroundBaseSubdued};
        --gpu-pulse: ${color ? `color-mix(in srgb, ${color} 25%, transparent)` : 'transparent'};
        transition: background-color ${euiTheme.animation.fast} ${euiTheme.animation.resistance};
        ${color && animate ? gpuPulse : ''};
        ${warm
          ? `&::after {
          content: '';
          position: absolute;
          top: 4px;
          right: 4px;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: ${colors.primary};
        }`
          : ''}
      `,
      gpuName: css`
        font-weight: ${euiTheme.font.weight.medium};
        color: ${colors.textHeading};
      `,
      gpuState: css`
        color: ${colors.textSubdued};
      `,
      replicaFooter: css`
        margin: ${euiTheme.size.s} 0 0;
        color: ${colors.textSubdued};
      `,
      caption: css`
        min-height: ${fullscreen ? '1.5em' : '2.6em'};
        margin: 0;
      `,
      legend: css`
        display: flex;
        flex-wrap: wrap;
        gap: ${euiTheme.size.s} ${euiTheme.size.m};
        list-style: none;
        margin: 0;
        padding: 0;
        color: ${colors.textSubdued};
      `,
      legendItem: css`
        display: inline-flex;
        align-items: center;
        gap: ${euiTheme.size.xs};
      `,
      swatchDot: (color) => css`
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: ${color};
      `,
      swatchRing: (color) => css`
        width: 10px;
        height: 10px;
        border-radius: 50%;
        box-sizing: border-box;
        border: 2px solid ${color};
        background: ${colors.backgroundBasePlain};
      `,
      swatchSquare: (background) => css`
        width: 10px;
        height: 10px;
        border-radius: 2px;
        background: ${background};
      `,
      belowGrid: css`
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: ${euiTheme.size.l};
        @media (max-width: ${STACK_BREAKPOINT}) {
          grid-template-columns: minmax(0, 1fr);
        }
      `,
      notesList: css`
        margin: 0;
        padding-left: ${euiTheme.size.l};
        li + li {
          margin-top: ${euiTheme.size.xs};
        }
      `,
      evidenceList: css`
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: ${euiTheme.size.s};
      `,
      evidenceHeader: css`
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: ${euiTheme.size.s};
      `,
      evidenceTitleWrap: css`
        display: inline-flex;
        align-items: center;
        gap: ${euiTheme.size.s};
        min-width: 0;
      `,
      evidenceTitle: css`
        color: ${colors.textHeading};
      `,
      evidenceDot: (color) => css`
        flex: 0 0 auto;
        width: ${euiTheme.size.s};
        height: ${euiTheme.size.s};
        border-radius: 50%;
        background: ${color};
      `,
      connector: {
        stroke: colors.borderBaseProminent,
        particleText: colors.backgroundBasePlain,
      },
    };
  }, [euiTheme, colors, fullscreen]);
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

const NodeCard = forwardRef(function NodeCard({ title, sub, active, narrow, styles }, ref) {
  return (
    <div ref={ref} css={styles.nodeCard(active, narrow)}>
      <EuiText size="s">
        <p css={styles.nodeTitle}>{title}</p>
      </EuiText>
      <EuiText size="xs">
        <p css={styles.nodeSub}>{sub}</p>
      </EuiText>
    </div>
  );
});

function Legend({ styles, requests, scenario, euiTheme }) {
  const items = [{ key: 'call1', label: 'Call 1', swatch: styles.swatchDot('var(--viz-series-1)') }];
  if (requests.length === 2) items.push({ key: 'call2', label: 'Call 2', swatch: styles.swatchDot('var(--viz-series-2)') });
  items.push(
    { key: 'tokens', label: 'Streamed tokens', swatch: styles.swatchRing('var(--viz-series-1)') },
    {
      key: 'computing',
      label: 'GPU computing',
      swatch: styles.swatchSquare(`color-mix(in srgb, var(--viz-series-1) 24%, ${euiTheme.colors.backgroundBasePlain})`),
    },
    { key: 'idle', label: 'GPU idle', swatch: styles.swatchSquare(euiTheme.colors.backgroundBaseSubdued) },
  );
  if (scenario === 'cache') items.push({ key: 'prefix', label: 'Prefix cached', swatch: styles.swatchDot(euiTheme.colors.primary) });
  return (
    <EuiText size="xs">
      <ul css={styles.legend} aria-label="Legend">
        {items.map((item) => (
          <li key={item.key} css={styles.legendItem}>
            <span css={item.swatch} aria-hidden="true" />
            {item.label}
          </li>
        ))}
      </ul>
    </EuiText>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function GpuTrafficExplainer({
  title = 'How each deployment handles inference',
  description = 'Compare the two-, four- and eight-B200 layouts, one server at a time. This is an explainer with simulated traffic and illustrative timing, not live telemetry or a performance benchmark.',
  defaultProfile = 'ultra8',
  defaultScenario = 'single',
  fullscreen = false,
  onSelectionChange,
}) {
  const { euiTheme } = useEuiTheme();
  const styles = useStyles(fullscreen);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const [initialSelection] = useState(() => readTrafficSelection(window.location.search, window.location.hash, { profile: defaultProfile, scenario: defaultScenario }));
  const [profile, setProfileState] = useState(initialSelection.profile);
  const [scenario, setScenarioState] = useState(initialSelection.scenario);
  const [t, setTState] = useState(0);
  const [playing, setPlayingState] = useState(!reduced);

  // The rAF loop reads refs so it never closes over stale state.
  const tRef = useRef(0);
  const playingRef = useRef(!reduced);
  const scenarioRef = useRef(scenario);
  const lastRef = useRef(0);
  const inViewRef = useRef(true);

  const setT = useCallback((value) => {
    tRef.current = value;
    setTState(value);
  }, []);
  const setPlaying = useCallback((value) => {
    playingRef.current = value;
    setPlayingState(value);
  }, []);
  useEffect(() => {
    scenarioRef.current = scenario;
  }, [scenario]);
  useEffect(() => {
    onSelectionChange?.({ profile, scenario });
  }, [onSelectionChange, profile, scenario]);

  const restart = useCallback(
    (play) => {
      setT(0);
      setPlaying(play);
      lastRef.current = 0;
    },
    [setT, setPlaying],
  );

  const setProfile = useCallback(
    (next, notify = false) => {
      const resolved = PROFILE_ALIASES[next] || next;
      if (!PROFILES[resolved]) return;
      setProfileState(resolved);
      restart(!reduced);
      if (notify) window.parent.postMessage({ type: 'az-deployment-profile-selected', profile: resolved }, '*');
    },
    [reduced, restart],
  );

  const setScenario = useCallback(
    (next) => {
      if (!MODES[next]) return;
      setScenarioState(next);
      restart(!reduced);
    },
    [reduced, restart],
  );

  const togglePlay = useCallback(() => {
    if (tRef.current >= MODES[scenarioRef.current].end) {
      setT(0);
      setPlaying(true);
    } else {
      setPlaying(!playingRef.current);
    }
    lastRef.current = 0;
  }, [setT, setPlaying]);

  // --- rAF tick (same step maths as the fragment) ---------------------------
  useEffect(() => {
    let frame = 0;
    const tick = (now) => {
      if (playingRef.current && lastRef.current && document.visibilityState !== 'hidden' && inViewRef.current) {
        const end = MODES[scenarioRef.current].end;
        const next = Math.min(end, tRef.current + Math.min((now - lastRef.current) / 1000, 0.08));
        setT(next);
        if (next >= end) setPlaying(false);
      }
      lastRef.current = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [setT, setPlaying]);

  // --- pause while scrolled out of view, resume (not restart) when back ------
  const panelRef = useRef(null);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        inViewRef.current = entry.isIntersecting;
      });
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  // --- external profile selection (report calculator links + postMessage) ---
  const animateDeployment = useCallback(
    (next) => {
      const resolved = PROFILE_ALIASES[next] || next;
      if (!PROFILES[resolved]) return false;
      setProfile(resolved);
      // Scroll the panel into view, then move focus to the heading for keyboard users.
      scrollToId('explainer');
      requestAnimationFrame(() => {
        const heading = document.getElementById(EXPLAINER_TITLE_ID);
        if (!heading) return;
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      });
      return true;
    },
    [setProfile],
  );

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== window && event.source !== window.parent) return;
      const data = event.data;
      if (data?.type === 'az-deployment-profile') setProfile(data.profile);
    };
    const onClick = (event) => {
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      const link = target?.closest?.('[data-traffic-profile]');
      if (!link) return;
      setProfile(link.dataset.trafficProfile);
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    window.__nvidiaAnimateDeployment = (profile) => animateDeployment(profile);
    const queued = window[ANIMATE_QUEUE_KEY];
    if (queued != null) {
      window[ANIMATE_QUEUE_KEY] = undefined;
      animateDeployment(queued);
    }
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      window.__nvidiaAnimateDeployment = (profile) => {
        window[ANIMATE_QUEUE_KEY] = profile;
      };
    };
  }, [setProfile, animateDeployment]);

  // --- derived animation state ----------------------------------------------
  const config = PROFILES[profile];
  const mode = MODES[scenario];
  const requests = useMemo(() => requestsFor(scenario, profile), [scenario, profile]);
  const active = requests.filter((r) => t >= r.begin && t < r.finish);
  const callsInFlight = requests.filter((r) => t >= r.start && t < r.finish + 2).length;
  const gpusComputing = new Set(active.map((r) => r.replica)).size * config.tp;
  const pathActive = requests.some((r) => t >= r.start && t < r.begin);
  const message = currentDetail(t, scenario, profile, requests, active);
  const ended = t >= mode.end;
  const playLabel = ended ? 'Replay' : playing ? 'Pause' : 'Play';

  // Only push caption updates to the live region when the clock is stopped.
  const [liveMessage, setLiveMessage] = useState(message);
  useEffect(() => {
    if (!playing) setLiveMessage(message);
  }, [playing, message]);

  // --- diagram geometry -----------------------------------------------------
  const containerRef = useRef(null);
  const alertRef = useRef(null);
  const inferenceRef = useRef(null);
  const ingressRef = useRef(null);
  const nimRef = useRef(null);
  const routerRef = useRef(null);
  const replicaRefs = useRef([]);
  const [narrow, setNarrow] = useState(false);
  const [geometry, setGeometry] = useState(null);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const base = container.getBoundingClientRect();
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top };
    };
    const nodes = [alertRef.current, inferenceRef.current, ingressRef.current, routerRef.current];
    const replicas = replicaRefs.current.slice(0, PROFILES[profile].replicas);
    if (nodes.some((n) => !n) || replicas.some((n) => !n) || replicas.length === 0 || !nimRef.current) return;
    const [alert, inference, ingress, router] = nodes.map(rect);
    const nim = rect(nimRef.current);
    const hops = [hop(alert, inference), hop(inference, ingress), hop(ingress, router, { mid: (ingress.bottom + nim.top) / 2 })];
    const branches = replicas.map((el) => hop(router, rect(el)));
    const next = { width: base.width, height: base.height, hops, branches };
    setGeometry((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [profile]);

  useLayoutEffect(() => {
    measure();
  }, [measure, narrow]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? container.clientWidth;
      setNarrow(width < DIAGRAM_NARROW_WIDTH);
      measure();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  const lanes = useMemo(() => {
    if (!geometry) return null;
    return geometry.branches.map((branch) => ({
      call: [...geometry.hops.map((h) => h.call), branch.call],
      token: [...geometry.hops.map((h) => h.token), branch.token],
    }));
  }, [geometry]);

  // --- particles (same emission schedule as the fragment; static under reduced motion) -
  const particles = [];
  if (lanes) {
    const laneFor = (replica) => lanes[Math.min(replica, lanes.length - 1)];
    if (reduced) {
      requests.forEach((r, index) => {
        const lane = laneFor(r.replica);
        particles.push({ key: `call-${r.id}`, kind: 'call', id: r.id, ...pointOnLanes(lane.call, 0.45 + index * 0.2) });
        particles.push({ key: `token-${r.id}`, kind: 'token', id: r.id, ...pointOnLanes(lane.token, 0.5 + index * 0.2, true) });
      });
    } else {
      requests.forEach((r) => {
        const lane = laneFor(r.replica);
        if (t >= r.start && t < r.begin) {
          particles.push({ key: `call-${r.id}`, kind: 'call', id: r.id, ...pointOnLanes(lane.call, (t - r.start) / (r.begin - r.start)) });
        }
        const first = r.begin + TOKEN_FIRST_OFFSET;
        let index = 0;
        for (let emit = first; emit < r.finish; emit += TOKEN_INTERVAL) {
          const p = (t - emit) / TOKEN_TRAVEL;
          if (p >= 0 && p <= 1) {
            particles.push({ key: `token-${r.id}-${index}`, kind: 'token', id: r.id, ...pointOnLanes(lane.token, p, true) });
          }
          index += 1;
        }
      });
    }
  }

  // --- deployment radio keyboard handling -----------------------------------
  const deploymentRefs = useRef([]);
  const onDeploymentKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % PROFILE_ORDER.length;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + PROFILE_ORDER.length) % PROFILE_ORDER.length;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = PROFILE_ORDER[nextIndex];
    setProfile(next, true);
    deploymentRefs.current[nextIndex]?.focus();
  };

  const replicaLetter = (index) => (index === 0 ? 'A' : 'B');
  const titleId = EXPLAINER_TITLE_ID;
  const deploymentLabelId = 'gpu-traffic-explainer-deployment';
  const SupportingContainer = fullscreen ? EuiAccordion : React.Fragment;

  return (
    <>
      <EuiPanel hasBorder paddingSize={fullscreen ? 'm' : 'l'} id="explainer" panelRef={panelRef} aria-label={fullscreen ? title : undefined} aria-labelledby={fullscreen ? undefined : titleId}>
        {fullscreen ? <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}><EuiBadge color="hollow">Simulated</EuiBadge></EuiFlexItem>
          <EuiFlexItem><EuiText size="xs" color="subdued"><p>Illustrative routing and timing; not live telemetry or measured performance.</p></EuiText></EuiFlexItem>
        </EuiFlexGroup> : <div css={styles.header}>
          <div css={styles.headerCopy}>
            <EuiTitle size="s">
              <h2 id={titleId}>{title}</h2>
            </EuiTitle>
            <EuiSpacer size="xs" />
            <EuiText size="s" color="subdued">
              <p>{description}</p>
            </EuiText>
          </div>
          <div css={styles.headerActions}>
            <EuiBadge color="hollow">Simulated</EuiBadge>
            {!fullscreen ? <EuiButtonEmpty
              size="s"
              iconType="external"
              iconSide="right"
              href={`${sitePath('index.html')}?${trafficQuery({ profile, scenario }, true)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open full screen
            </EuiButtonEmpty> : null}
          </div>
        </div>}

        <EuiSpacer size={fullscreen ? 's' : 'l'} />

        {fullscreen ? <>
          <EuiFlexGroup gutterSize="m" alignItems="center" responsive={false} wrap>
            <EuiFlexItem grow={false}><EuiText size="s"><strong>Deployment</strong></EuiText></EuiFlexItem>
            <EuiFlexItem grow={false} css={css`max-inline-size: 100%;`}>
              <EuiButtonGroup legend="Deployment" type="single" variant="selection" buttonSize="s" wrap idSelected={profile} onChange={(id) => setProfile(id, true)}>
                {PROFILE_ORDER.map((key) => {
                  const label = deploymentLabel(key);
                  return <EuiButton key={key} id={key} aria-label={`${label.gpus}, ${label.model}, ${label.replicas}`} data-test-subj={`gpu-traffic-deployment-${key}`}>{label.gpus} · {label.model}</EuiButton>;
                })}
              </EuiButtonGroup>
            </EuiFlexItem>
            <EuiFlexItem><EuiText size="xs" color="subdued"><p>{deploymentLabel(profile).replicas}</p></EuiText></EuiFlexItem>
          </EuiFlexGroup>
        </> : <><EuiText size="xs">
          <p id={deploymentLabelId} css={styles.deploymentTitle}>
            Deployment
          </p>
        </EuiText>
        <EuiSpacer size="s" />
        <div role="radiogroup" aria-labelledby={deploymentLabelId} css={styles.deploymentGrid}>
          {PROFILE_ORDER.map((key, index) => {
            const selected = key === profile;
            const label = deploymentLabel(key);
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                ref={(el) => {
                  deploymentRefs.current[index] = el;
                }}
                onClick={() => {
                  if (!selected) setProfile(key, true);
                }}
                onKeyDown={(event) => onDeploymentKeyDown(event, index)}
                css={styles.deploymentCard(selected)}
                data-test-subj={`gpu-traffic-deployment-${key}`}
                data-own-style
              >
                {/* Spans only: a <button> may not contain block elements. */}
                <span css={styles.deploymentCopy}>
                  <span css={styles.deploymentName}>{label.gpus}</span>
                  <span css={styles.deploymentMeta}>{label.model}</span>
                  <span css={styles.deploymentSub}>{label.replicas}</span>
                </span>
              </button>
            );
          })}
        </div>
        </>}

        {profile === 'super2' ? (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="warning" size="s" title={profileNote('super2')} />
          </>
        ) : null}

        <EuiSpacer size={fullscreen ? 's' : 'l'} />

        <div css={styles.controlsRow}>
          <div>
            <EuiFlexGroup gutterSize="m" alignItems="center" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <EuiText size="s">
                  <strong>Traffic</strong>
                </EuiText>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
            <EuiButtonGroup
              legend="Traffic"
              type="single"
              variant="selection"
              buttonSize="s"
              idSelected={scenario}
              onChange={(id) => setScenario(id)}
              data-test-subj="gpu-traffic-mode"
            >
              {MODE_OPTIONS.map((option) => (
                <EuiButton key={option.id} id={option.id}>
                  {option.label}
                </EuiButton>
              ))}
            </EuiButtonGroup>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiSpacer size="xs" />
            <EuiText size="xs" color="subdued">
              <p>{modeDescription(scenario, profile)}</p>
            </EuiText>
          </div>
          <div css={styles.chips}>
            <EuiBadge color="hollow" css={styles.chip}>
              Calls in flight<span css={styles.chipValue}>{callsInFlight}</span>
            </EuiBadge>
            <EuiBadge color="hollow" css={styles.chip}>
              GPUs computing
              <span css={styles.chipValue}>
                {gpusComputing} / {config.gpus}
              </span>
            </EuiBadge>
          </div>
        </div>

        <EuiSpacer size="m" />

        <EuiPanel
          color="subdued"
          paddingSize="m"
          hasBorder
          css={css`
            border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
          `}
        >
          <div
            ref={containerRef}
            css={styles.diagram}
            role="img"
            aria-label={`Illustrative ${config.gpus}-GPU ${config.model} deployment with ${config.replicas} model replica${
              config.replicas === 1 ? '' : 's'
            }, using ${config.tp} GPU${config.tp === 1 ? '' : 's'} per replica. Filled numbered circles are inference calls; hollow circles are streamed tokens.`}
          >
            <div css={styles.topRow(narrow)}>
              <NodeCard ref={alertRef} styles={styles} narrow={narrow} active={pathActive} title="Elastic AlertZero" sub="AI worker call" />
              <div css={styles.topSpacer(narrow)} aria-hidden="true" />
              <NodeCard
                ref={inferenceRef}
                styles={styles}
                narrow={narrow}
                active={pathActive}
                title="Inference endpoint"
                sub={<EuiCode transparentBackground>{config.endpoint}</EuiCode>}
              />
              <div css={styles.topSpacer(narrow)} aria-hidden="true" />
              <NodeCard ref={ingressRef} styles={styles} narrow={narrow} active={pathActive} title="Secure ingress" sub="ngrok + auth gateway" />
            </div>

            <div css={styles.verticalGap} aria-hidden="true" />

            <EuiPanel hasBorder color="transparent" paddingSize="m" panelRef={nimRef}>
              <EuiText size="s">
                <p css={styles.nimLabel}>
                  <span>
                    NVIDIA NIM · {config.gpus} B200 GPUs · {config.model}
                  </span>
                </p>
              </EuiText>
              <div css={styles.routerRow}>
                <div ref={routerRef} css={styles.routerCard(pathActive)}>
                  <EuiText size="s">
                    <p css={styles.nodeTitle}>Dynamo router</p>
                  </EuiText>
                  <EuiText size="xs">
                    <p css={styles.nodeSub}>Cache + load aware</p>
                  </EuiText>
                </div>
              </div>

              <div css={styles.verticalGap} aria-hidden="true" />

              <div css={styles.replicaRow}>
                {Array.from({ length: config.replicas }, (_, index) => {
                  const batched = active.filter((r) => r.replica === index);
                  const r = batched[0];
                  const warm = scenario === 'cache' && index === 0 && t >= 4.7;
                  const color = r ? `var(--viz-series-${r.id})` : null;
                  const status =
                    batched.length > 1
                      ? 'Calls 1 + 2 · batched'
                      : r
                        ? `Call ${r.id} · generating`
                        : warm
                          ? 'Model loaded · prefix warm'
                          : 'Model loaded · ready';
                  const cellState = batched.length > 1 ? 'Batch' : r ? 'Compute' : 'Ready';
                  return (
                    <div
                      key={index}
                      ref={(el) => {
                        replicaRefs.current[index] = el;
                      }}
                      css={styles.replicaCard(Boolean(r), color)}
                    >
                      <div css={styles.replicaHeader}>
                        <EuiText size="s">
                          <span css={styles.replicaTitle}>
                            Replica {replicaLetter(index)}
                          </span>
                        </EuiText>
                        <EuiText size="xs">
                          <span css={styles.statusChip}>{status}</span>
                        </EuiText>
                      </div>
                      <div css={styles.gpuGrid(fullscreen && !narrow ? config.tp : config.tp === 1 ? 1 : 2)}>
                        {Array.from({ length: config.tp }, (__, j) => (
                          <div key={j} css={styles.gpuCell(color, !reduced, warm)}>
                            <EuiText size="xs">
                              <span css={styles.gpuName}>GPU {index * config.tp + j}</span>
                            </EuiText>
                            <EuiText size="xs">
                              <span css={styles.gpuState}>{cellState}</span>
                            </EuiText>
                          </div>
                        ))}
                      </div>
                      <EuiText size="xs">
                        <p css={styles.replicaFooter}>
                          {config.model} · TP{config.tp}
                        </p>
                      </EuiText>
                    </div>
                  );
                })}
              </div>
            </EuiPanel>

            {geometry ? (
              <svg css={styles.overlay} width={geometry.width} height={geometry.height} aria-hidden="true" focusable="false">
                <defs>
                  <marker id="gpu-traffic-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M2 1 L8 5 L2 9" fill="none" stroke={styles.connector.stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </marker>
                </defs>
                {[...geometry.hops, ...geometry.branches].map((segment, index) => (
                  <g key={index} fill="none" stroke={styles.connector.stroke} strokeWidth="1.5">
                    <path d={toPath(segment.call)} markerEnd="url(#gpu-traffic-arrow)" />
                    <path d={toPath(segment.token)} markerStart="url(#gpu-traffic-arrow)" />
                  </g>
                ))}
                {particles.map((particle) =>
                  particle.kind === 'call' ? (
                    <g key={particle.key}>
                      <circle cx={particle.x} cy={particle.y} r="8" fill={`var(--viz-series-${particle.id})`} />
                      <text
                        x={particle.x}
                        y={particle.y}
                        dy="3.5"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={euiTheme.font.weight.semiBold}
                        fill={styles.connector.particleText}
                      >
                        {particle.id}
                      </text>
                    </g>
                  ) : (
                    <circle
                      key={particle.key}
                      cx={particle.x}
                      cy={particle.y}
                      r="4"
                      fill={styles.connector.particleText}
                      stroke={`var(--viz-series-${particle.id})`}
                      strokeWidth="2"
                    />
                  ),
                )}
              </svg>
            ) : null}
          </div>
        </EuiPanel>

        <EuiSpacer size={fullscreen ? 's' : 'm'} />

        <EuiText size="s" color="subdued">
          <p css={styles.caption} data-test-subj="gpu-traffic-caption">
            {message}
          </p>
        </EuiText>
        <EuiScreenReaderOnly>
          <p aria-live="polite" aria-atomic="true">
            {liveMessage}
          </p>
        </EuiScreenReaderOnly>

        <EuiSpacer size={fullscreen ? 's' : 'm'} />

        <div css={styles.controlsRow}>
          <EuiButton
            size="s"
            fill={fullscreen}
            iconType={ended ? 'refresh' : playing ? 'pause' : 'play'}
            onClick={togglePlay}
            aria-label={`${playLabel} animation`}
            data-test-subj="gpu-traffic-play"
          >
            {playLabel}
          </EuiButton>
          <Legend styles={styles} requests={requests} scenario={scenario} euiTheme={euiTheme} />
        </div>
      </EuiPanel>

      <EuiSpacer size={fullscreen ? 's' : 'l'} />

      <SupportingContainer {...(fullscreen ? { id: 'gpu-traffic-notes', buttonContent: 'Notes and evidence sources', paddingSize: 'm' } : {})}>
      <div css={styles.belowGrid}>
        <div>
          <EuiTitle size="xxs">
            {fullscreen ? <h2>Notes</h2> : <h3>Notes</h3>}
          </EuiTitle>
          <EuiSpacer size="s" />
          <EuiText size="s">
            <ul css={styles.notesList}>
              {NOTES.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </EuiText>
        </div>
        <div>
          <EuiTitle size="xxs">
            {fullscreen ? <h2>Evidence sources</h2> : <h3>Evidence sources</h3>}
          </EuiTitle>
          <EuiSpacer size="s" />
          <ul css={styles.evidenceList}>
            {EVIDENCE_SOURCES.map((source) => (
              <li key={source.badge}>
                <EuiPanel
                  hasBorder
                  color="subdued"
                  paddingSize="m"
                  hasShadow={false}
                  css={css`
                    border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
                  `}
                >
                  <div css={styles.evidenceHeader}>
                    <span css={styles.evidenceTitleWrap}>
                      <span
                        aria-hidden="true"
                        css={styles.evidenceDot(source.badge === 'Frontier' ? euiTheme.colors.accent : euiTheme.colors.success)}
                      />
                      <EuiText size="s">
                        <strong css={styles.evidenceTitle}>{source.title}</strong>
                      </EuiText>
                    </span>
                    <EuiBadge color="hollow">{source.badge}</EuiBadge>
                  </div>
                  <EuiSpacer size="xs" />
                  <EuiText size="s" color="subdued">
                    <p>{source.text}</p>
                  </EuiText>
                </EuiPanel>
              </li>
            ))}
          </ul>
        </div>
      </div>
      </SupportingContainer>
    </>
  );
}

export default GpuTrafficExplainer;
