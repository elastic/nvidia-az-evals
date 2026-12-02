import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { css } from '@emotion/react';
import { EuiAccordion, EuiButton, EuiFormRow, EuiRange, EuiSelect, EuiButtonEmpty, EuiCallOut, EuiCode, EuiFlexGroup, EuiFlexItem, EuiText, EuiTitle, useEuiTheme } from '@elastic/eui';
import { EvalPage, LoadError, Loading } from './EvalPage';
import { sitePath } from './site';
import { NvidiaLightbox, SIDE_BY_SIDE, groupScreenshotScreens } from './NvidiaLightbox';
import GpuTrafficExplainer from './GpuTrafficExplainer';
import NvidiaSizing from './NvidiaSizing';
import { mobileReportStyles } from './mobileReportStyles';
import publicReportHtml from '../../nvidia/report.html?raw';
import {
  BackToTop,
  DownloadsSection,
  NvidiaHero,
  SETUP_STAGES,
  SIDE_NAV_SPY_IDS,
  SideTrack,
  scrollToId,
  useSectionScrollSpy,
  useSetupStageSpy,
} from './nvidiaChrome';

function themeLogo(img) {
  const encoded = (img.getAttribute('src') || '').split(',')[1];
  if (!encoded) return;
  const svg = new DOMParser().parseFromString(atob(encoded), 'image/svg+xml').documentElement;
  if (svg.querySelector('parsererror')) return;
  svg.setAttribute('class', img.getAttribute('class') || '');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', img.getAttribute('alt') || '');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  if (img.classList.contains('elastic-logo')) {
    svg.querySelectorAll('path').forEach((path) => {
      if ((path.getAttribute('fill') || '').toLowerCase() === '#1c1e23') path.setAttribute('fill', 'currentColor');
    });
  }
  svg.querySelector('#NVIDIA')?.setAttribute('fill', 'currentColor');
  img.replaceWith(img.ownerDocument.importNode(svg, true));
}

function wrapAlias(doc, target, aliasId) {
  if (!target || doc.getElementById(aliasId)) return;
  const wrap = doc.createElement('div');
  wrap.id = aliasId;
  target.parentNode.insertBefore(wrap, target);
  wrap.appendChild(target);
}

const SCREEN_TYPE_LABELS = {
  conversation: 'Investigation',
  workflow: 'Workflow',
  trace: 'Agent trace',
};

function pairScreenshotCards(doc, evidence) {
  if (!evidence) return;

  const laneSelect = evidence.querySelector('#ui-evidence-lane');
  if (laneSelect) {
    const label = laneSelect.closest('label');
    if (label) {
      const text = label.childNodes[0];
      if (text && text.nodeType === Node.TEXT_NODE) text.textContent = 'Show: ';
    }
    [...laneSelect.options].forEach((option) => {
      if (option.value === 'all') option.textContent = 'Both lanes';
      if (option.value === 'NIM') option.textContent = 'NIM';
      if (option.value === 'Frontier') option.textContent = 'Frontier';
    });
  }

  evidence.querySelectorAll('.ui-evidence-worker .ui-evidence-cards').forEach((grid) => {
    const cards = [...grid.querySelectorAll(':scope > .ui-evidence-card')];
    if (!cards.length) return;
    const worker = grid.closest('.ui-evidence-worker')?.querySelector(':scope > h3')?.textContent?.trim() || '';
    const order = [];
    const pairs = new Map();
    cards.forEach((card) => {
      const raw = (card.id || '').replace(/^ui-capture-/, '');
      const base = raw.replace(/-nim-/g, '-').replace(/-frontier-/g, '-');
      if (!pairs.has(base)) {
        pairs.set(base, { base, kind: card.dataset.kind || '', nim: null, frontier: null });
        order.push(base);
      }
      const entry = pairs.get(base);
      if (card.dataset.lane === 'Frontier') entry.frontier = card;
      else entry.nim = card;
    });

    while (grid.firstChild) grid.removeChild(grid.firstChild);
    grid.classList.add('ui-evidence-screens');

    order.forEach((base) => {
      const { kind, nim, frontier } = pairs.get(base);
      const article = doc.createElement('article');
      article.className = 'ui-evidence-screen';
      article.dataset.screenId = base;
      article.dataset.kind = kind;
      if (worker) article.dataset.worker = worker;

      const header = doc.createElement('div');
      header.className = 'ui-evidence-screen-header';
      const title = doc.createElement('h4');
      const typeName = SCREEN_TYPE_LABELS[kind] || kind || 'Screenshot';
      title.textContent = worker ? `${worker} · ${typeName}` : typeName;
      const compare = doc.createElement('button');
      compare.type = 'button';
      compare.className = 'ui-compare-side';
      compare.dataset.screenId = base;
      compare.textContent = 'Compare side by side';
      if (!nim || !frontier) compare.disabled = true;
      header.append(title, compare);

      const lanes = doc.createElement('div');
      lanes.className = 'ui-evidence-screen-lanes';
      [nim, frontier].forEach((card) => {
        if (!card) return;
        card.querySelector(':scope > h4')?.remove();
        lanes.appendChild(card);
      });

      article.append(header, lanes);
      grid.appendChild(article);
    });
  });

  evidence.dataset.laneFilter = laneSelect?.value || 'all';
}

function patchEvidenceFilterScript(text) {
  const next = text.replace(
    /const filter=\(\)=>root\.querySelectorAll\('\.ui-evidence-card'\)\.forEach\(card=>\{card\.hidden=\(lane\.value!=='all'&&card\.dataset\.lane!==lane\.value\)\|\|\(kind\.value!=='all'&&card\.dataset\.kind!==kind\.value\);\}\);/,
    `const filter=()=>{root.dataset.laneFilter=lane.value;root.querySelectorAll('.ui-evidence-screen').forEach(screen=>{screen.hidden=kind.value!=='all'&&screen.dataset.kind!==kind.value;});root.querySelectorAll('.ui-evidence-card').forEach(card=>{if(card.closest('.ui-evidence-screen')){card.hidden=false;return;}card.hidden=(lane.value!=='all'&&card.dataset.lane!==lane.value)||(kind.value!=='all'&&card.dataset.kind!==kind.value);});};`,
  );
  if (next === text) return text;
  return next.replace(
    /lane\.addEventListener\('change',filter\);kind\.addEventListener\('change',filter\);/,
    "lane.addEventListener('change',filter);kind.addEventListener('change',filter);filter();",
  );
}

function sectionShell(doc, id) {
  const section = doc.createElement('section');
  section.id = id;
  section.className = 'nvidia-sec';
  const body = doc.createElement('div');
  body.className = 'nvidia-sec-body';
  section.append(body);
  return { section, body };
}

/** Nested pages that belong with a primary setup stage. */
const SETUP_STAGE_EXTRAS = {
  'setup-host': ['setup-runtime'],
  'setup-operations': ['setup-troubleshooting'],
};

function transformSetupGuide(doc, customerSetup) {
  if (!customerSetup) return;

  const toc = customerSetup.querySelector('ol.setup-toc');
  if (toc) {
    const heading = toc.previousElementSibling;
    if (heading && /^H[1-6]$/.test(heading.tagName) && /Follow these stages/i.test(heading.textContent || '')) {
      heading.remove();
    }
    toc.remove();
  }

  const start = customerSetup.querySelector('#setup-start');
  const reference = customerSetup.querySelector('#setup-reference');
  const stagePages = SETUP_STAGES.map((stage) => {
    const primary = customerSetup.querySelector(`#${CSS.escape(stage.id)}`);
    if (!primary) return null;
    const extras = (SETUP_STAGE_EXTRAS[stage.id] || [])
      .map((id) => customerSetup.querySelector(`#${CSS.escape(id)}`))
      .filter(Boolean);
    return { stage, primary, extras };
  }).filter(Boolean);

  if (!stagePages.length) return;

  const card = doc.createElement('div');
  card.id = 'sec-stage';
  card.className = 'nvidia-setup-stage-card';
  card.dataset.stageId = stagePages[0].stage.id;

  const panels = doc.createElement('div');
  panels.className = 'nvidia-setup-stage-panels';

  stagePages.forEach(({ stage, primary, extras }, index) => {
    const panel = doc.createElement('div');
    panel.className = 'nvidia-setup-stage-panel';
    panel.dataset.stageId = stage.id;
    panel.hidden = index !== 0;
    panel.appendChild(primary);
    extras.forEach((extra) => panel.appendChild(extra));
    panels.appendChild(panel);
  });

  const nav = doc.createElement('div');
  nav.className = 'nvidia-setup-stage-nav';
  const prev = doc.createElement('button');
  prev.type = 'button';
  prev.className = 'nvidia-setup-prev';
  prev.textContent = 'Previous stage';
  prev.disabled = true;
  const next = doc.createElement('button');
  next.type = 'button';
  next.className = 'nvidia-setup-next';
  next.textContent = 'Next stage';
  next.disabled = stagePages.length < 2;
  nav.append(prev, next);

  card.append(panels, nav);

  if (start?.nextSibling) customerSetup.insertBefore(card, start.nextSibling);
  else if (start) start.after(card);
  else customerSetup.prepend(card);

  if (reference && reference.parentNode === customerSetup) {
    customerSetup.appendChild(reference);
  }
  // Put the kit download on the same row as "Files supplied with this report".
  if (reference) {
    const filesHeading = [...reference.querySelectorAll('h3')].find((heading) =>
      /Files supplied with this report/i.test(heading.textContent || ''),
    );
    const actions = filesHeading?.nextElementSibling;
    if (filesHeading && actions?.classList?.contains('screen-actions')) {
      const row = doc.createElement('div');
      row.className = 'setup-files-header';
      filesHeading.replaceWith(row);
      row.append(filesHeading, actions);
      actions.querySelector('a.button')?.classList.add('setup-kit-download');
    }
  }

  const script = doc.createElement('script');
  script.textContent = `
(() => {
  const card = document.getElementById('sec-stage');
  if (!card) return;
  const panels = [...card.querySelectorAll('.nvidia-setup-stage-panel')];
  const prev = card.querySelector('.nvidia-setup-prev');
  const next = card.querySelector('.nvidia-setup-next');
  let index = Math.max(0, panels.findIndex((panel) => !panel.hidden));
  const show = (nextIndex, { scroll } = {}) => {
    if (nextIndex < 0 || nextIndex >= panels.length) return;
    index = nextIndex;
    panels.forEach((panel, i) => { panel.hidden = i !== index; });
    card.dataset.stageId = panels[index].dataset.stageId || '';
    if (prev) prev.disabled = index <= 0;
    if (next) next.disabled = index >= panels.length - 1;
    if (scroll) window.__nvidiaScrollTo?.('sec-stage');
    card.dispatchEvent(new CustomEvent('nvidia-setup-stage', { bubbles: true, detail: { stageId: card.dataset.stageId, index } }));
  };
  prev?.addEventListener('click', () => show(index - 1, { scroll: true }));
  next?.addEventListener('click', () => show(index + 1, { scroll: true }));
  window.__nvidiaShowSetupStage = (stageId, opts) => {
    const nextIndex = panels.findIndex((panel) => panel.dataset.stageId === stageId);
    if (nextIndex >= 0) show(nextIndex, opts);
  };
  show(index);
})();
`;
  customerSetup.appendChild(script);
}

function reportMarkup(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const main = doc.querySelector('main');
  if (!main) throw new Error('nvidia/report.html: missing report content');
  main.querySelector('.report-nav')?.remove();
  main.querySelector('#ui-evidence-lightbox')?.remove();
  main.querySelector('#brief-eyebrow')?.remove();
  main.querySelectorAll('.setup-meta, .setup-footer').forEach((element) => element.remove());
  main.querySelectorAll('h1').forEach((heading) => {
    const subheading = doc.createElement('h2');
    [...heading.attributes].forEach((attr) => subheading.setAttribute(attr.name, attr.value));
    while (heading.firstChild) subheading.appendChild(heading.firstChild);
    heading.replaceWith(subheading);
  });
  main.querySelectorAll('[href^="/nvidia/"]').forEach((link) => {
    link.setAttribute('href', sitePath(link.getAttribute('href').slice(1)));
  });
  main.querySelectorAll('.elastic-logo, .nvidia-logo').forEach(themeLogo);
  // Match architecture diagram arrowheads to the open chevrons used in the GPU traffic animation.
  const archArrow = main.querySelector('svg.architecture marker#arrow');
  if (archArrow) {
    archArrow.setAttribute('viewBox', '0 0 10 10');
    archArrow.setAttribute('refX', '8');
    archArrow.setAttribute('refY', '5');
    archArrow.setAttribute('markerWidth', '7');
    archArrow.setAttribute('markerHeight', '7');
    archArrow.setAttribute('orient', 'auto');
    const tip = archArrow.querySelector('path');
    if (tip) {
      tip.setAttribute('d', 'M2 1 L8 5 L2 9');
      tip.setAttribute('fill', 'none');
      tip.setAttribute('stroke', '#68818c');
      tip.setAttribute('stroke-width', '1.5');
      tip.setAttribute('stroke-linecap', 'round');
      tip.setAttribute('stroke-linejoin', 'round');
    }
  }
  const frame = main.querySelector('#gpu-traffic-frame');
  if (frame) {
    const slot = doc.createElement('div');
    slot.id = 'explainer-slot';
    frame.replaceWith(slot);
  }
  const trafficSection = main.querySelector('#gpu-traffic');
  if (trafficSection) {
    [...trafficSection.children].forEach((child) => {
      if (child.id !== 'explainer-slot') child.remove();
    });
  }
  // Evidence sources move into the React panel; drop the duplicate strip.
  const strip = trafficSection?.nextElementSibling;
  if (strip?.classList?.contains('scope-strip')) strip.remove();

  wrapAlias(doc, main.querySelector('#gpu-traffic'), 'sec-explainer');
  wrapAlias(doc, main.querySelector('#scenario-explorer'), 'sec-tests');
  main.querySelector('#ui-evidence .ui-evidence-index .section-heading')?.remove();
  pairScreenshotCards(doc, main.querySelector('#ui-evidence'));

  main.querySelectorAll('script').forEach((script) => {
    if (script.type === 'application/json') return;
    let text = script.textContent || '';
    text = text.replace(
      /const dialog=document\.getElementById\('ui-evidence-lightbox'\)[\s\S]*?dialog\.addEventListener\('close',\(\)=>large\.removeAttribute\('src'\)\);/,
      '',
    );
    text = patchEvidenceFilterScript(text);
    text = text.replace(
      "$('scenario-explorer').scrollIntoView({behavior:'smooth',block:'start'})",
      "window.__nvidiaScrollTo?.('sec-tests')",
    );
    text = text.replace(/href="#gpu-traffic"/g, 'href="#sec-explainer"');
    // Second-valued keys end in "_s"; show the unit with the value instead of as a stray "s" on the label.
    text = text.replace(
      "'<dt>'+esc(labelKey(k))+'</dt><dd>'+factHTML(x)+'</dd>'",
      "(()=>{const sec=/_s$/.test(k)&&typeof x==='number';return '<dt>'+esc(sec?labelKey(k).replace(/ s$/,''):labelKey(k))+'</dt><dd>'+factHTML(x)+(sec?' s':'')+'</dd>';})()",
    );
    // #brief-eyebrow is stripped from the page chrome; keep the calculator script from aborting.
    text = text.replace(
      /if\(data\.final_candidate\)\$\('brief-eyebrow'\)\.textContent=([^;]+);/,
      "if(data.final_candidate && $('brief-eyebrow'))$('brief-eyebrow').textContent=$1;",
    );
    script.textContent = text;
  });

  let captures = [];
  let sizingData = null;
  let versions = [];
  const brief = main.querySelector('#brief-data');
  if (brief) {
    try {
      const briefJson = JSON.parse(brief.textContent);
      captures = briefJson?.in_product_evidence?.captured_screenshots || [];
      const arch = briefJson?.architecture;
      if (arch) {
        // Same pieces, same order and wording as the report script's text line, shown one per chip.
        versions = [
          `NIM ${String(arch.image).split('/').at(-1)}`,
          `vLLM ${arch.vllm}`,
          `Dynamo ${arch.dynamo}`,
          'Ultra 550B-A55B NVFP4',
          `Elastic ${arch.Elastic_version}`,
        ];
      }
      sizingData = {
        profiles: briefJson?.profiles || [],
        calculatorDefaults: briefJson?.calculator_defaults,
        recommendationCalculator: briefJson?.recommendation_calculator,
      };
    } catch {
      captures = [];
    }
  }

  const takeUntil = (startEl, endEl) => {
    const nodes = [];
    let node = startEl;
    while (node && node !== endEl) {
      const next = node.nextSibling;
      nodes.push(node);
      node = next;
    }
    return nodes;
  };

  const brief1 = main.querySelector('#brief-page1');
  const brief2 = main.querySelector('#brief-page2');
  const comparison = main.querySelector('#comparison-overview');
  const setup = main.querySelector('#customer-setup');
  const evidence = main.querySelector('#ui-evidence');
  const firstScript = [...main.childNodes].find((node) => node.nodeName === 'SCRIPT');

  const overview = sectionShell(doc, 'sec-overview');
  takeUntil(brief1, brief2).forEach((node) => overview.body.appendChild(node));

  const sizing = sectionShell(doc, 'sec-sizing');
  // The Sizing UI is rendered by <NvidiaSizing /> into #sizing-slot. The original markup stays in the
  // document, hidden, because the report's inline scripts still read and write its elements by id
  // (performance and token tables, the calculator inputs, the legacy plots).
  const sizingSlot = doc.createElement('div');
  sizingSlot.id = 'sizing-slot';
  const sizingLegacy = doc.createElement('div');
  sizingLegacy.id = 'sizing-legacy';
  sizingLegacy.hidden = true;
  sizingLegacy.setAttribute('aria-hidden', 'true');
  sizing.body.append(sizingSlot, sizingLegacy);
  takeUntil(brief2, comparison).forEach((node) => sizingLegacy.appendChild(node));

  const results = sectionShell(doc, 'sec-results');
  takeUntil(comparison, setup).forEach((node) => results.body.appendChild(node));

  const setupSec = sectionShell(doc, 'sec-setup');
  takeUntil(setup, evidence).forEach((node) => setupSec.body.appendChild(node));
  transformSetupGuide(doc, setupSec.body.querySelector('#customer-setup'));

  const shots = sectionShell(doc, 'sec-screenshots');
  takeUntil(evidence, firstScript).forEach((node) => shots.body.appendChild(node));

  const scripts = [...main.querySelectorAll(':scope > script')];
  while (main.firstChild) main.removeChild(main.firstChild);
  main.append(overview.section, sizing.section, results.section, setupSec.section, shots.section, ...scripts);

  const versionsLine = main.querySelector('#architecture-versions');
  if (versionsLine && versions.length) {
    versionsLine.hidden = true;
    const slot = doc.createElement('div');
    slot.id = 'architecture-versions-slot';
    versionsLine.after(slot);
  }

  // Static callouts become real EuiCallOut components (mounted through portals into these slots).
  const callouts = [];
  main.querySelectorAll('.recommend, .limits-box, .explorer-baseline, .setup-callout').forEach((el) => {
    if (el.closest('#sizing-legacy')) return;
    const lead = el.firstElementChild?.tagName === 'STRONG' ? el.firstElementChild : null;
    const titleHtml = lead ? lead.innerHTML : '';
    if (lead) lead.remove();
    const slot = doc.createElement('div');
    slot.setAttribute('data-callout-slot', String(callouts.length));
    callouts.push({
      color: el.classList.contains('warning') ? 'warning' : 'primary',
      titleHtml,
      bodyHtml: el.innerHTML.trim(),
    });
    el.replaceWith(slot);
  });

  return { html: main.innerHTML, captures, sizingData, callouts, versions };
}

const LEGACY_BUTTON_SELECTOR = [
  'button.secondary',
  'a.button',
  'button[id$="-download"]',
  '#scenario-more',
  '.worker-filter-button',
  '.ui-compare-side',
  '.nvidia-setup-prev',
  '.nvidia-setup-next',
].join(',');

/** How a native report button is shown as an EUI button. Returns null to leave an element alone. */
function describeLegacyButton(el) {
  if (el.closest('[hidden], #sizing-legacy, #ui-evidence-lightbox') || /\beui/.test(el.className || '')) return null;
  const text = (el.textContent || '').replace(/\s*→\s*$/, '').trim();
  if (!text) return null;
  if (el.matches('.worker-filter-button')) return { Comp: EuiButton, color: 'text', size: 's', iconType: 'sortRight', iconSide: 'right', block: true, fullWidth: true };
  if (el.matches('.ui-compare-side')) return { Comp: EuiButtonEmpty, size: 'xs' };
  if (el.matches('.nvidia-setup-prev')) return { Comp: EuiButton, color: 'text', size: 's', iconType: 'sortLeft' };
  if (el.matches('.nvidia-setup-next')) return { Comp: EuiButton, color: 'text', size: 's', iconType: 'sortRight', iconSide: 'right' };
  const secondary = el.classList.contains('secondary');
  return {
    Comp: EuiButton,
    // Sits in a row with form controls, so it uses the matching taller size.
    size: el.closest('.ui-evidence-controls') ? 'm' : 's',
    ...(secondary ? { color: 'text' } : {}),
    ...(/^download/i.test(text) ? { iconType: 'download' } : {}),
  };
}

function UpgradedButton({ el, host, cfg }) {
  const { Comp, block, ...props } = cfg;
  const read = () => ({
    disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true',
    pressed: el.getAttribute('aria-pressed') === 'true',
    label: (el.textContent || '').replace(/\s*→\s*$/, '').trim(),
    hidden: el.hidden || el.style.display === 'none' || el.getAttribute('aria-hidden') === 'true',
  });
  const [state, setState] = useState(read);
  useEffect(() => {
    const sync = () => setState((prev) => {
      const next = read();
      return prev.disabled === next.disabled && prev.pressed === next.pressed && prev.label === next.label && prev.hidden === next.hidden ? prev : next;
    });
    const observer = new MutationObserver(sync);
    observer.observe(el, { attributes: true, characterData: true, childList: true, subtree: true });
    return () => observer.disconnect();
  }, [el]);
  useLayoutEffect(() => { host.hidden = state.hidden; }, [host, state.hidden]);
  if (state.hidden) return null;
  return (
    <Comp
      {...props}
      {...(state.pressed ? { color: 'primary', fill: true } : {})}
      isDisabled={state.disabled}
      isSelected={el.hasAttribute('aria-pressed') ? state.pressed : undefined}
      onClick={() => el.click()}
    >
      {state.label}
    </Comp>
  );
}

/**
 * The report's own scripts create and re-render plain buttons. Each one stays in the DOM, hidden, so the
 * scripts keep working; a real EUI button is mounted beside it and forwards its click.
 */
function ReportButtons({ rootRef, ready }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !ready) return undefined;
    const hosts = new Map();
    let counter = 0;
    const sync = () => {
      let changed = false;
      root.querySelectorAll(LEGACY_BUTTON_SELECTOR).forEach((el) => {
        if (hosts.has(el)) return;
        const cfg = describeLegacyButton(el);
        if (!cfg) return;
        const host = document.createElement('span');
        host.className = 'nvidia-btn-host';
        host.style.display = cfg.block ? 'block' : 'inline-block';
        el.before(host);
        el.setAttribute('data-upgraded', '');
        hosts.set(el, { host, cfg, key: counter++ });
        changed = true;
      });
      hosts.forEach((value, el) => {
        if (!el.isConnected) {
          value.host.remove();
          hosts.delete(el);
          changed = true;
        }
      });
      if (changed) setItems([...hosts.entries()].map(([el, value]) => ({ el, ...value })));
    };
    sync();
    const observer = new MutationObserver((records) => {
      if (records.every((r) => r.target.closest?.('.nvidia-btn-host'))) return;
      sync();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [rootRef, ready]);
  return items.map(({ el, host, cfg, key }) => createPortal(<UpgradedButton el={el} host={host} cfg={cfg} />, host, String(key)));
}

function UpgradedAccordion({ el, id }) {
  const { euiTheme } = useEuiTheme();
  const summary = el.querySelector(':scope > summary');
  const contentRef = useRef(null);
  const [open, setOpen] = useState(el.open);
  useEffect(() => {
    const observer = new MutationObserver(() => setOpen(el.open));
    observer.observe(el, { attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [el]);
  // Move the report's own nodes into the accordion so the scripts that look them up by id keep working.
  useLayoutEffect(() => {
    const box = contentRef.current;
    // Closed native disclosures keep their nodes out of EUI's measured child
    // tree until opened. Large raw-evidence panels otherwise all render on
    // startup, including their nested accordions and ResizeObservers.
    if (!box || !open) return undefined;
    const nodes = [...el.childNodes].filter((node) => node !== summary);
    let wrapper = null;
    if (el.classList.contains('supplementary-scope')) {
      // Everything before the per-lane grid is the shared expectations; keep it together in one container.
      wrapper = document.createElement('div');
      wrapper.className = 'nvidia-shared-box';
    }
    let inShared = Boolean(wrapper);
    nodes.forEach((node) => {
      if (node.classList?.contains('evidence-grid')) inShared = false;
      (inShared ? wrapper : box).appendChild(node);
    });
    if (wrapper) box.insertBefore(wrapper, box.firstChild);
    return () => {
      // Nested upgrades can insert sibling hosts after this effect runs. Move
      // the current children back in order so close/reopen cannot strand or
      // reorder those hosts in EUI's hidden measured tree.
      const current = [...box.childNodes].flatMap((node) =>
        node === wrapper ? [...wrapper.childNodes] : [node]
      );
      current.forEach((node) => el.appendChild(node));
      wrapper?.remove();
    };
  }, [el, summary, open]);
  return (
    <EuiAccordion
      id={id}
      forceState={open ? 'open' : 'closed'}
      onToggle={(isOpen) => {
        el.open = isOpen;
      }}
      paddingSize={el.classList.contains('case-compare-details') ? 'none' : 'm'}
      buttonContent={
        <EuiTitle size={el.id === 'gpu-telemetry-annex' || el.classList.contains('measurement-disclosure') ? 'xs' : 'xxs'}>
          <span
            css={css`
              display: flex;
              flex-wrap: wrap;
              align-items: baseline;
              justify-content: space-between;
              gap: 0 ${euiTheme.size.l};
              inline-size: 100%;
              /* A disclosure may carry a second, supporting line of text after its name. */
              > :not(:first-child) {
                font-weight: ${euiTheme.font.weight.regular};
                color: ${euiTheme.colors.textSubdued};
              }
            `}
            dangerouslySetInnerHTML={{ __html: summary ? summary.innerHTML : '' }}
          />
        </EuiTitle>
      }
    >
      <div ref={contentRef} className="nvidia-acc-box" />
    </EuiAccordion>
  );
}

/** Report disclosures (details/summary) are shown as EuiAccordion; the original element stays hidden. */
function ReportAccordions({ rootRef, ready }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !ready) return undefined;
    const hosts = new Map();
    let counter = 0;
    const sync = () => {
      let changed = false;
      root.querySelectorAll('details').forEach((el) => {
        if (hosts.has(el) || el.hasAttribute('data-upgraded')) return;
        if (el.closest('[hidden], #sizing-legacy, #ui-evidence-lightbox')) return;
        if (el.parentElement?.closest('details:not([open])')) return;
        if (!el.querySelector(':scope > summary')) return;
        const host = document.createElement('div');
        host.className = 'nvidia-btn-host';
        host.setAttribute('data-kind', el.className || '');
        if (el.id) host.setAttribute('data-id', el.id);
        if (el.parentElement?.classList.contains('case-evidence')) host.setAttribute('data-group', '');
        el.before(host);
        el.setAttribute('data-upgraded', '');
        hosts.set(el, { host, key: counter++ });
        changed = true;
      });
      hosts.forEach((value, el) => {
        if (!el.isConnected) {
          value.host.remove();
          hosts.delete(el);
          changed = true;
        }
      });
      if (changed) setItems([...hosts.entries()].map(([el, value]) => ({ el, ...value })));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [rootRef, ready]);
  return items.map(({ el, host, key }) =>
    createPortal(<UpgradedAccordion el={el} id={`nvidia-report-accordion-${key}`} />, host, String(key))
  );
}

function UpgradedCallout({ el, color }) {
  const lead = el.firstElementChild;
  const boxRef = useRef(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const nodes = [...el.childNodes].filter((node) => node !== lead);
    nodes.forEach((node) => box.appendChild(node));
    return () => nodes.forEach((node) => el.appendChild(node));
  }, [el, lead]);
  return (
    <EuiCallOut
      color={color}
      size="s"
      title={lead ? <span dangerouslySetInnerHTML={{ __html: lead.innerHTML }} /> : undefined}
    >
      <EuiText size="s">
        <div ref={boxRef} />
      </EuiText>
    </EuiCallOut>
  );
}

/** Callouts the report's script renders inside each test card ("What this means", "Comparison boundary"). */
function ReportCallouts({ rootRef, ready }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !ready) return undefined;
    const hosts = new Map();
    let counter = 0;
    const sync = () => {
      let changed = false;
      root.querySelectorAll('.result-takeaway, .comparison-check').forEach((el) => {
        if (hosts.has(el) || el.hasAttribute('data-upgraded')) return;
        if (el.closest('[hidden], #sizing-legacy')) return;
        if (!el.firstElementChild) return;
        const host = document.createElement('div');
        host.className = 'nvidia-btn-host';
        host.setAttribute('data-callout', '');
        el.before(host);
        el.setAttribute('data-upgraded', '');
        hosts.set(el, { host, key: counter++, color: el.classList.contains('comparison-check') ? 'warning' : 'primary' });
        changed = true;
      });
      hosts.forEach((value, el) => {
        if (!el.isConnected) {
          value.host.remove();
          hosts.delete(el);
          changed = true;
        }
      });
      if (changed) setItems([...hosts.entries()].map(([el, value]) => ({ el, ...value })));
    };
    sync();
    const observer = new MutationObserver((records) => {
      if (records.every((r) => r.target.closest?.('.nvidia-btn-host'))) return;
      sync();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [rootRef, ready]);
  return items.map(({ el, host, key, color }) => createPortal(<UpgradedCallout el={el} color={color} />, host, String(key)));
}

/** GPU appendix: EUI selects and sliders that drive the report's own (hidden) native controls. */
function GpuAnnexControls({ controls }) {
  const { euiTheme } = useEuiTheme();
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  useEffect(() => {
    const observer = new MutationObserver(refresh);
    observer.observe(controls, { childList: true, subtree: true, attributes: true, characterData: true });
    const timers = [50, 400, 1500].map((ms) => setTimeout(refresh, ms));
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [controls]);

  const get = (id) => controls.querySelector(`#${id}`);
  const send = (el, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
  };
  const labelOf = (id) => (get(id)?.closest('label')?.firstChild?.textContent || '').trim();
  const select = (id) => {
    const el = get(id);
    if (!el) return null;
    return (
      <EuiFormRow label={labelOf(id)} fullWidth>
        <EuiSelect
          fullWidth
          aria-label={labelOf(id)}
          options={[...el.options].map((o) => ({ value: o.value, text: o.textContent }))}
          value={el.value}
          onChange={(event) => send(el, event.target.value)}
        />
      </EuiFormRow>
    );
  };
  const range = (id) => {
    const el = get(id);
    if (!el) return null;
    const out = get(`${id}-value`);
    return (
      <EuiFormRow label={labelOf(id)} helpText={out?.textContent || ' '} fullWidth>
        <EuiRange
          fullWidth
          aria-label={labelOf(id)}
          min={Number(el.min) || 0}
          max={Number(el.max) || 0}
          step={1}
          value={Number(el.value) || 0}
          onChange={(event) => send(el, event.currentTarget.value)}
        />
      </EuiFormRow>
    );
  };
  const row = css`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: ${euiTheme.size.base} ${euiTheme.size.xl};
    & > .euiFormRow + .euiFormRow {
      margin-block-start: 0;
    }
    @media (max-width: 760px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `;
  return (
    <div
      css={css`
        display: flex;
        flex-direction: column;
        gap: ${euiTheme.size.base};
        margin-block: ${euiTheme.size.base};
      `}
    >
      <div css={row}>
        {select('gpu-group')}
        {select('gpu-metric')}
      </div>
      <div css={row}>
        {range('gpu-start')}
        {range('gpu-end')}
      </div>
    </div>
  );
}

function ReportGpuControls({ rootRef, ready }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !ready) return undefined;
    const hosts = new Map();
    const sync = () => {
      let changed = false;
      root.querySelectorAll('.controls').forEach((controls) => {
        if (hosts.has(controls) || !controls.querySelector('#gpu-start')) return;
        const host = document.createElement('div');
        host.className = 'nvidia-btn-host';
        host.setAttribute('data-controls', '');
        controls.before(host);
        controls.setAttribute('data-upgraded', '');
        hosts.set(controls, { host });
        changed = true;
      });
      hosts.forEach((value, controls) => {
        if (!controls.isConnected) {
          value.host.remove();
          hosts.delete(controls);
          changed = true;
        }
      });
      if (changed) setItems([...hosts.entries()].map(([controls, value]) => ({ controls, ...value })));
    };
    sync();
    const observer = new MutationObserver((records) => {
      if (records.every((r) => r.target.closest?.('.nvidia-btn-host'))) return;
      sync();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [rootRef, ready]);
  return items.map(({ controls, host }, index) => createPortal(<GpuAnnexControls controls={controls} />, host, String(index)));
}

function ReportCallOut({ color, titleHtml, bodyHtml }) {
  return (
    <EuiCallOut
      color={color}
      size="s"
      title={titleHtml ? <span dangerouslySetInnerHTML={{ __html: titleHtml }} /> : undefined}
    >
      <EuiText size="s">
        <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
      </EuiText>
    </EuiCallOut>
  );
}

export function Nvidia({ colorMode, onToggleColorMode }) {
  const { euiTheme } = useEuiTheme();
  const rootRef = useRef(null);
  const titleRef = useRef(null);
  const returnFocusRef = useRef(null);
  const scriptsRan = useRef(false);
  const [markup, setMarkup] = useState('');
  const [captures, setCaptures] = useState([]);
  const [error, setError] = useState('');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [screenIndex, setScreenIndex] = useState(0);
  const [lightboxLane, setLightboxLane] = useState('NIM');
  const [explainerSlot, setExplainerSlot] = useState(null);
  const [sizingSlot, setSizingSlot] = useState(null);
  const [sizingData, setSizingData] = useState(null);
  const [callouts, setCallouts] = useState([]);
  const [versions, setVersions] = useState([]);
  const [versionsSlot, setVersionsSlot] = useState(null);
  const [calloutSlots, setCalloutSlots] = useState([]);
  const activeId = useSectionScrollSpy(SIDE_NAV_SPY_IDS, Boolean(markup));
  const activeStageId = useSetupStageSpy(Boolean(markup) && activeId === 'sec-setup');
  const screens = groupScreenshotScreens(captures);

  const jumpToSetupStage = (stageId) => {
    if (typeof window.__nvidiaShowSetupStage === 'function') {
      window.__nvidiaShowSetupStage(stageId, { scroll: true });
    } else {
      scrollToId(stageId);
    }
  };
  const trafficSeries = colorMode === 'dark' ? ['#37B8DC', '#FF995E'] : ['#0DA1C9', '#ED6723'];
  const selectChevron = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="none" stroke="${euiTheme.colors.textSubdued}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M4 6.5 8 10.5 12 6.5"/></svg>`,
  );
  const plotSeries = (colorMode === 'dark'
    ? ['#37B8DC', '#16C5C0', '#24C292', '#3788FF']
    : ['#0DA1C9', '#00B0AA', '#04AE7E', '#0B64DD']
  )
    .map((color, index) => {
      const n = index + 1;
      return `
        #throughput-plot rect:nth-of-type(${n}) {
          fill: ${color} !important;
        }
        #latency-plot line:nth-of-type(${n}),
        #latency-plot circle:nth-of-type(${n}),
        #latency-plot path:nth-of-type(${n}) {
          fill: ${color} !important;
          stroke: ${color} !important;
        }
      `;
    })
    .join('');
  const pageCss = css`
    padding-bottom: 96px;
    .nvidia-columns {
      display: flex;
      align-items: flex-start;
      gap: 28px;
    }
    .nvidia-content {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .nvidia-sec + .nvidia-sec {
      margin-top: ${euiTheme.size.l};
    }
    .nvidia-sec-body {
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .nvidia-sec-body > .print-page,
    .nvidia-sec-body > .explorer-intro,
    .nvidia-sec-body > .measurement-section,
    .nvidia-sec-body > #scenario-explorer,
    .nvidia-sec-body > #sec-tests > #scenario-explorer,
    .nvidia-sec-body > #supplementary-controls,
    .nvidia-sec-body > .setup-page,
    .nvidia-sec-body > .ui-evidence,
    .nvidia-sec-body > #calculator,
    .nvidia-sec-body > #readable-results-print,
    .nvidia-sec-body > #neutral-performance-strip,
    .nvidia-sec-body > #customer-setup {
      margin: 0;
    }
    .nvidia-setup-stage-card {
      background: ${euiTheme.colors.backgroundBasePlain};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      padding: ${euiTheme.size.l};
    }
    .nvidia-setup-stage-panel > .setup-page {
      margin: 0 0 ${euiTheme.size.l};
      border: none;
      padding: 0;
      background: transparent;
      box-shadow: none;
    }
    .nvidia-setup-stage-panel > .setup-page:last-child {
      margin-bottom: 0;
    }
    .nvidia-setup-stage-nav {
      display: flex;
      justify-content: space-between;
      gap: ${euiTheme.size.m};
      margin-top: ${euiTheme.size.l};
      padding-top: ${euiTheme.size.m};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    .nvidia-setup-prev,
    .nvidia-setup-next {
      appearance: none;
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      background: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textParagraph};
      font: inherit;
      font-size: ${euiTheme.size.m};
      padding: ${euiTheme.size.s} ${euiTheme.size.m};
      cursor: pointer;
      &:focus-visible {
        outline: 2px solid ${euiTheme.colors.primary};
        outline-offset: 2px;
      }
      &:hover:not(:disabled) {
        background: ${euiTheme.colors.backgroundBaseInteractiveHover || euiTheme.colors.lightShade};
      }
      &:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
    }
    @media (max-width: 900px) {
      .nvidia-columns {
        flex-direction: column;
      }
      [data-test-subj='nvidia-side-track'] {
        position: relative;
        top: auto;
        max-height: none;
        width: 100%;
        flex-basis: auto;
        border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
        padding-right: 0;
        padding-bottom: ${euiTheme.size.m};
      }
    }
    ${mobileReportStyles(euiTheme)}
  `;
  const reportCss = css`
    color: ${euiTheme.colors.textParagraph};
    font-family: ${euiTheme.font.family};
    line-height: ${euiTheme.font.lineHeightMultiplier};
    & [id] {
      scroll-margin-top: calc(var(--euiFixedHeadersOffset, ${euiTheme.size.xxxl}) + 8px);
    }
    #customer-setup {
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    #customer-setup > .setup-page {
      margin: 0;
    }
    h1:not([class*='eui']),
    h2:not([class*='eui']),
    h3:not([class*='eui']),
    h4:not([class*='eui']) {
      color: ${euiTheme.colors.textHeading};
      font-weight: ${euiTheme.font.weight.bold};
      line-height: 1.25;
    }
    h1:not([class*='eui']) {
      font-size: ${euiTheme.base * 1.75}px;
      margin: ${euiTheme.size.xs} 0 0;
    }
    h2:not([class*='eui']) {
      font-size: ${euiTheme.base * 1.25}px;
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.s};
    }
    h2:has(#ratings-state) {
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      margin-top: ${euiTheme.size.l};
      padding-top: ${euiTheme.size.l};
    }
    h3:not([class*='eui']) {
      font-size: ${euiTheme.base}px;
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.s};
    }
    p,
    li {
      color: ${euiTheme.colors.textParagraph};
    }
    p,
    ul,
    ol {
      margin: 0 0 ${euiTheme.size.base};
    }
    .setup-check {
      margin: ${euiTheme.size.base} 0;
    }
    .expected-strip p {
      margin: 0;
    }
    .ui-evidence-worker > h3 {
      margin: 0 0 ${euiTheme.size.base};
      font-size: ${euiTheme.base * 1.25}px;
    }
    .ui-evidence-card figcaption small {
      display: block;
      margin-top: ${euiTheme.size.xs};
    }
    .ui-evidence-card figcaption a {
      margin-inline: ${euiTheme.size.s} ${euiTheme.size.m};
    }
    a {
      color: ${euiTheme.colors.textPrimary};
    }
    header {
      display: flex;
      justify-content: space-between;
      gap: ${euiTheme.size.l};
      align-items: flex-start;
      border-bottom: ${euiTheme.border.width.thick} solid ${euiTheme.colors.borderBasePlain};
      padding-bottom: ${euiTheme.size.m};
    }
    .print-page,
    .explorer-intro,
    .measurement-section,
    #scenario-explorer,
    #supplementary-controls,
    .setup-page,
    .ui-evidence-index,
    .ui-evidence-worker,
    .supplementary-comparison,
    .scenario-card,
    .plot-card,
    .worker-comparison-card,
    .calc-option {
      background: ${euiTheme.colors.backgroundBasePlain};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      padding: ${euiTheme.size.l};
      margin: 0 0 ${euiTheme.size.l};
      box-shadow: none;
    }
    .eyebrow,
    .setup-kicker,
    .ui-evidence-kicker,
    .calc-primary-kicker {
      color: ${euiTheme.colors.textPrimary};
      font-size: ${euiTheme.base * 0.7}px;
      font-weight: ${euiTheme.font.weight.bold};
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .stamp,
    .tiny,
    .small,
    .method-note,
    .ui-evidence-note,
    .setup-meta,
    .setup-caption,
    .page-footer,
    .metric-note {
      color: ${euiTheme.colors.textSubdued};
      font-size: ${euiTheme.base * 0.8}px;
    }
    .page-footer,
    .setup-footer,
    .ui-evidence-footer {
      display: flex;
      justify-content: space-between;
      gap: ${euiTheme.size.base};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      margin-top: ${euiTheme.size.l};
      padding-top: ${euiTheme.size.s};
    }
    .vendor-logos {
      display: flex;
      align-items: center;
      gap: ${euiTheme.size.l};
      color: ${euiTheme.colors.textHeading};
    }
    .elastic-logo,
    .nvidia-logo {
      display: block;
      color: inherit;
    }
    .elastic-logo {
      inline-size: 117px;
      block-size: 40px;
    }
    .nvidia-logo {
      inline-size: 158px;
      block-size: 30px;
    }
    [data-upgraded] {
      display: none !important;
    }
    [data-callout-slot] {
      margin: ${euiTheme.size.m} 0;
    }
    .recommend,
    .setup-callout,
    .limits-box,
    .explorer-baseline,
    .result-takeaway,
    .calc-primary {
      background: ${euiTheme.colors.backgroundBasePrimary};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePrimary};
      border-radius: ${euiTheme.border.radius.panel};
      color: ${euiTheme.colors.textParagraph};
      padding: ${euiTheme.size.m} ${euiTheme.size.base};
      margin: ${euiTheme.size.m} 0;
    }
    .setup-callout.warning,
    .comparison-check,
    .calc-quality-note,
    .build-state {
      background: ${euiTheme.colors.backgroundBaseWarning};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBaseWarning};
      color: ${euiTheme.colors.textParagraph};
      border-radius: ${euiTheme.border.radius.panel};
      padding: ${euiTheme.size.m} ${euiTheme.size.base};
    }
    .result-takeaway strong:first-child,
    .comparison-check strong:first-child {
      color: ${euiTheme.colors.textHeading};
    }
    .scope-strip,
    .worker-score-pair,
    .screen-actions,
    .case-links,
    .ui-evidence-worker-links {
      display: flex;
      flex-wrap: wrap;
      gap: ${euiTheme.size.s};
    }
    .ui-evidence-worker-links {
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.m};
      gap: 0;
      align-items: center;
    }
    .ui-evidence-worker-links > a + a::before {
      content: '•';
      display: inline-block;
      margin-inline: ${euiTheme.size.s};
      color: ${euiTheme.colors.textParagraph};
      text-decoration: none;
    }
    .ui-evidence-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: ${euiTheme.size.m};
      margin: 0 0 ${euiTheme.size.s};
      padding-top: ${euiTheme.size.s};
    }
    .ui-evidence-controls label {
      display: grid;
      gap: ${euiTheme.size.s};
      min-inline-size: 180px;
      flex: 1 1 180px;
    }
    .ui-evidence-controls button {
      min-block-size: 32px;
      margin: 0;
    }
    .ui-trace-summary {
      margin-top: ${euiTheme.size.l};
      padding-top: ${euiTheme.size.m};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    .ui-trace-summary h3 {
      margin-top: 0;
    }
    .ui-trace-downloads {
      display: flex;
      flex-wrap: wrap;
      gap: ${euiTheme.size.s};
      margin: ${euiTheme.size.m} 0;
    }
    .ui-trace-token-note {
      margin-top: ${euiTheme.size.m};
    }
    .architecture-versions,
    .method-note,
    .calc-benchmark-note {
      margin-top: ${euiTheme.size.m};
    }
    .worker-comparison + p,
    .worker-comparison + .small {
      margin-top: ${euiTheme.size.m};
    }
    .calc-export {
      display: flex;
      flex-wrap: wrap;
      gap: ${euiTheme.size.s};
      margin-top: ${euiTheme.size.l};
    }
    .screen-actions {
      margin-top: ${euiTheme.size.m};
    }
    .setup-files-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: ${euiTheme.size.m};
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.m};
    }
    .setup-files-header h3 {
      margin: 0;
    }
    .setup-files-header .screen-actions {
      margin: 0;
    }
    a.button.setup-kit-download {
      background: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textParagraph};
      border-color: ${euiTheme.colors.borderBasePlain};
      text-decoration: none;
    }
    a.button.setup-kit-download:hover {
      background: ${euiTheme.colors.backgroundBaseSubdued};
    }
    .scope-strip > span,
    .count-badge,
    .evidence-tag,
    .case-worker,
    .draft-badge,
    .calc-pilot-tag {
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      color: ${euiTheme.colors.textParagraph};
      padding: ${euiTheme.size.xs} ${euiTheme.size.s};
      font-size: ${euiTheme.base * 0.75}px;
    }
    .architecture-wrap {
      overflow-x: auto;
    }
    .gpu-traffic-section {
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.xl};
      padding-top: ${euiTheme.size.l};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      --viz-series-1: ${trafficSeries[0]};
      --viz-series-2: ${trafficSeries[1]};
    }
    #explainer-slot {
      min-width: 0;
    }
    .gpu-traffic-jump {
      display: inline-block;
      margin-top: ${euiTheme.size.s};
      text-decoration: none;
    }
    .calc-option .gpu-traffic-jump {
      margin-inline-start: 0;
    }
    .table-wrap,
    .criteria-wrap,
    .metric-table-wrap {
      overflow: auto;
      margin-block: ${euiTheme.size.m};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      background: ${euiTheme.colors.backgroundBasePlain};
    }
    table:not([class*='eui']) {
      border-collapse: separate;
      border-spacing: 0;
      inline-size: 100%;
      margin-block: ${euiTheme.size.m};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      overflow: hidden;
      background: ${euiTheme.colors.backgroundBasePlain};
    }
    .table-wrap table,
    .criteria-wrap table,
    .metric-table-wrap table {
      margin-block: 0;
      border: none;
      border-radius: 0;
      overflow: visible;
    }
    th:not([class*='eui']),
    td:not([class*='eui']) {
      border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      padding: ${euiTheme.size.s};
      text-align: start;
      vertical-align: top;
      color: ${euiTheme.colors.textParagraph};
    }
    th:not([class*='eui']):first-child,
    td:not([class*='eui']):first-child {
      padding-inline-start: ${euiTheme.size.base};
    }
    th:not([class*='eui']):last-child,
    td:not([class*='eui']):last-child {
      padding-inline-end: ${euiTheme.size.base};
    }
    table:not([class*='eui']) tr:last-child > th,
    table:not([class*='eui']) tr:last-child > td {
      border-bottom: none;
    }
    .result-criteria th + th,
    .result-criteria th + td,
    .result-criteria td + td,
    .result-metrics th + th,
    .result-metrics th + td,
    .result-metrics td + td {
      border-inline-start: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    th:not([class*='eui']) {
      background: ${euiTheme.colors.backgroundBaseSubdued};
      color: ${euiTheme.colors.textSubdued};
      font-size: ${euiTheme.base * 0.75}px;
      font-weight: ${euiTheme.font.weight.bold};
    }
    .num {
      text-align: end;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .grade-green {
      background: ${euiTheme.colors.backgroundLightSuccess};
      color: ${euiTheme.colors.textSuccess};
    }
    .grade-amber {
      background: ${euiTheme.colors.backgroundLightWarning};
      color: ${euiTheme.colors.textWarning};
    }
    .grade-red {
      background: ${euiTheme.colors.backgroundLightDanger};
      color: ${euiTheme.colors.textDanger};
    }
    .grade-grey {
      background: ${euiTheme.colors.backgroundBaseSubdued};
      color: ${euiTheme.colors.textSubdued};
    }
    .score,
    .paired-grades b,
    .worker-score > strong {
      display: inline-block;
      border-radius: ${euiTheme.border.radius.control};
      padding: ${euiTheme.size.xs} ${euiTheme.size.s};
      font-weight: ${euiTheme.font.weight.bold};
    }
    .matrix-grade {
      inline-size: 108px;
      text-align: center;
      white-space: nowrap;
    }
    .paired-grades {
      display: flex;
      justify-content: center;
      gap: ${euiTheme.size.xs};
    }
    .paired-grades > span {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }
    .paired-grades small,
    .score-sub {
      color: ${euiTheme.colors.textSubdued};
      font-size: 10px;
      line-height: 1.2;
    }
    .score-sub {
      display: block;
      margin-top: 2px;
      text-align: center;
    }
    .paired-grades b {
      min-inline-size: 22px;
      padding: 2px ${euiTheme.size.xs};
      font-size: 13px;
      line-height: 1.2;
      text-align: center;
    }
    .legend {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: ${euiTheme.size.xs};
      margin-top: ${euiTheme.size.s};
    }
    .legend span {
      border-radius: ${euiTheme.border.radius.control};
      padding: 2px ${euiTheme.size.s};
      font-size: 11px;
      font-weight: ${euiTheme.font.weight.bold};
      line-height: 1.3;
    }
    .plot-grid,
    .calc-layout,
    .case-observations,
    .case-costs,
    .evidence-grid,
    .ui-evidence-cards,
    .supplementary-links {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: ${euiTheme.size.l};
    }
    .case-costs {
      grid-template-columns: minmax(0, 1fr);
    }
    .case-costs .metric-note:last-child {
      margin-block-end: 0;
    }
    .timing-lanes {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: ${euiTheme.size.l};
      margin-block: ${euiTheme.size.s} ${euiTheme.size.base};
    }
    .timing-value {
      display: flex;
      align-items: baseline;
      gap: ${euiTheme.size.m};
      margin: 0 0 ${euiTheme.size.xs};
      font-variant-numeric: tabular-nums;
    }
    .timing-scope {
      margin: 0;
    }
    .setup-page ul,
    .setup-page ol {
      padding-inline-start: ${euiTheme.size.l};
      margin-block: ${euiTheme.size.m};
    }
    .setup-page ul { list-style: disc; }
    .setup-page ol { list-style: decimal; }
    .setup-page li + li { margin-block-start: ${euiTheme.size.s}; }
    .case-observations {
      margin-block: ${euiTheme.size.l};
    }
    .case-observations > section {
      min-inline-size: 0;
      border-inline-start: ${euiTheme.border.width.thick} solid ${euiTheme.colors.success};
      padding-inline-start: ${euiTheme.size.base};
    }
    .case-observations > section:nth-child(2) {
      border-inline-start-color: ${euiTheme.colors.accent};
    }
    .lane-observed {
      margin: 0 0 ${euiTheme.size.s};
      line-height: 1.5;
    }
    .lane-dot {
      display: inline-block;
      inline-size: 8px;
      block-size: 8px;
      margin-inline-end: 6px;
      border-radius: 50%;
      vertical-align: middle;
    }
    .nim-dot {
      background: ${euiTheme.colors.success};
    }
    .frontier-dot {
      background: ${euiTheme.colors.accent};
    }
    .supplementary-comparison > h3 {
      margin: ${euiTheme.size.m} 0 ${euiTheme.size.l};
      font-size: 22px;
      line-height: 1.3;
    }
    .supplementary-comparison > .metric-note {
      margin: ${euiTheme.size.m} 0 ${euiTheme.size.l};
    }
    .supplementary-comparison .metric-table-wrap {
      max-inline-size: 640px;
    }
    .supplementary-links strong {
      display: block;
      margin-bottom: ${euiTheme.size.s};
      color: ${euiTheme.colors.textSubdued};
      font-size: 12px;
    }
    .supplementary-scope,
    .supplementary-chart {
      padding-block: ${euiTheme.size.base};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    #scenario-more {
      margin-top: ${euiTheme.size.l};
    }
    #scenario-explorer > .screen-actions {
      margin-top: ${euiTheme.size.base};
    }
    .worker-comparison,
    .calc-option-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: ${euiTheme.size.base};
    }
    #comparison-overview > p:first-of-type {
      margin-bottom: ${euiTheme.size.l};
    }
    #comparison-scope {
      margin-bottom: ${euiTheme.size.l};
    }
    #score-anchor-table .facts {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      column-gap: ${euiTheme.size.m};
      row-gap: ${euiTheme.size.s};
      margin: ${euiTheme.size.base} 0;
    }
    #score-anchor-table dt {
      margin: 0;
      min-inline-size: 36px;
      padding: 2px ${euiTheme.size.s};
      border-radius: ${euiTheme.border.radius.control};
      text-align: center;
      font-size: 13px;
      font-weight: ${euiTheme.font.weight.bold};
      line-height: 1.3;
      font-variant-numeric: tabular-nums;
    }
    #score-anchor-table dd {
      margin: 0;
      min-inline-size: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .worker-comparison-card {
      display: flex;
      flex-direction: column;
      min-inline-size: 0;
    }
    .worker-card-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: ${euiTheme.size.s};
    }
    .worker-card-top h3 {
      margin: 0;
      font-size: 20px;
      line-height: 1.2;
      color: ${euiTheme.colors.textHeading};
    }
    .worker-card-top > span {
      font-size: 12px;
      color: ${euiTheme.colors.textSubdued};
      white-space: nowrap;
    }
    .worker-comparison-card .worker-headline {
      margin: 10px 0 0;
      font-size: 14px;
      line-height: 1.45;
      color: ${euiTheme.colors.textParagraph};
    }
    .worker-comparison-card .worker-score-pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${euiTheme.size.s};
      margin: 14px 0;
    }
    .worker-comparison-card .worker-score {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: ${euiTheme.size.s};
    }
    .worker-comparison-card .worker-score > span {
      font-size: 12px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textSubdued};
    }
    .worker-comparison-card .worker-score > strong {
      font-size: 22px;
      line-height: 1;
      padding: 7px 9px;
    }
    .worker-comparison-card .worker-score > strong small {
      font-size: 10px;
      font-weight: 500;
      margin-inline-start: 2px;
    }
    .worker-comparison-card .worker-meaning {
      margin: 0 0 ${euiTheme.size.l};
      font-size: 13px;
      line-height: 1.45;
      color: ${euiTheme.colors.textSubdued};
    }
    div.nvidia-btn-host {
      padding-block: ${euiTheme.size.s};
    }
    div.nvidia-btn-host[data-controls] {
      padding: 0;
    }
    div.nvidia-btn-host[data-callout] {
      padding: 0;
      margin-block: ${euiTheme.size.s};
    }
    .case-costs > div.nvidia-btn-host[data-callout] {
      margin-block: 0;
    }
    div.nvidia-btn-host[data-id='gpu-telemetry-annex'] {
      padding: ${euiTheme.size.l};
      background: ${euiTheme.colors.backgroundBasePlain};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
    }
    .nvidia-btn-host[data-kind~='case-compare-details'] {
      padding: ${euiTheme.size.m} ${euiTheme.size.l};
    }
    .worker-comparison-card .nvidia-btn-host {
      margin-top: auto;
    }
    .worker-comparison-card .worker-filter-button {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: ${euiTheme.size.m};
      inline-size: 100%;
      margin-top: auto;
      text-align: start;
      font-size: 14px;
      font-weight: ${euiTheme.font.weight.bold};
      background: transparent;
      color: ${euiTheme.colors.textPrimary};
      border-color: ${euiTheme.colors.borderBasePrimary};
    }
    .worker-comparison-card .worker-filter-button[aria-pressed='true'] {
      background: ${euiTheme.colors.backgroundLightPrimary};
      color: ${euiTheme.colors.textPrimary};
      border-color: ${euiTheme.colors.primary};
    }
    .calc-option {
      display: flex;
      flex-direction: column;
    }
    .calc-option button,
    .calc-option .gpu-traffic-jump {
      display: flex;
      align-items: center;
      justify-content: center;
      inline-size: 100%;
      margin-inline: 0;
      text-align: center;
    }
    .calc-option button {
      margin-top: auto;
    }
    .calc-option .calc-option-note {
      margin-bottom: ${euiTheme.size.l};
    }
    .scenario-toolbar,
    .calc-advanced-grid {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr;
      gap: ${euiTheme.size.base};
      margin: ${euiTheme.size.l} 0;
    }
    .section-heading,
    .page-title,
    .setup-title,
    .ui-evidence-heading {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: ${euiTheme.size.base};
      border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      padding-bottom: ${euiTheme.size.s};
      margin-bottom: ${euiTheme.size.m};
    }
    .calc-title-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: ${euiTheme.size.base};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      margin-top: ${euiTheme.size.l};
      padding-top: ${euiTheme.size.l};
      margin-bottom: ${euiTheme.size.m};
    }
    .section-heading h2,
    .page-title h2,
    .setup-title h2,
    .ui-evidence-heading h2,
    .calc-title-row h2 {
      margin: ${euiTheme.size.xs} 0 0;
    }
    label:not([class*='eui']) {
      display: grid;
      gap: ${euiTheme.size.xs};
      color: ${euiTheme.colors.textHeading};
      font-size: ${euiTheme.base * 0.8}px;
      font-weight: ${euiTheme.font.weight.semiBold};
    }
    input:not([class*='eui']),
    select:not([class*='eui']),
    button:not([class*='eui']):not([data-own-style]),
    .button:not([class*='eui']) {
      font: inherit;
    }
    /* Native form controls inherit the label's weight; keep them at the regular EUI control weight. */
    input:not([class*='eui']),
    select:not([class*='eui']) {
      font-weight: ${euiTheme.font.weight.regular};
      font-size: ${euiTheme.base * 0.875}px;
    }
    input:not([class*='eui']),
    select:not([class*='eui']) {
      inline-size: 100%;
      padding: ${euiTheme.size.s};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      background-color: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textParagraph};
    }
    select:not([class*='eui']) {
      appearance: none;
      padding-inline-end: calc(${euiTheme.size.m} + ${euiTheme.size.base} + ${euiTheme.size.s});
      background-image: url("data:image/svg+xml,${selectChevron}");
      background-repeat: no-repeat;
      background-position: right ${euiTheme.size.m} center;
      background-size: ${euiTheme.size.base};
    }
    button:not([class*='eui']):not([data-own-style]),
    .button:not([class*='eui']) {
      background: ${euiTheme.colors.backgroundFilledPrimary};
      color: ${euiTheme.colors.textInverse};
      border: ${euiTheme.border.width.thin} solid transparent;
      border-radius: ${euiTheme.border.radius.control};
      padding: ${euiTheme.size.s} ${euiTheme.size.m};
      cursor: pointer;
    }
    .secondary:not([class*='eui']),
    button.secondary:not([class*='eui']) {
      background: transparent;
      color: ${euiTheme.colors.textPrimary};
      border-color: ${euiTheme.colors.borderBasePrimary};
    }
    .worker-filter-button[aria-pressed='true'] {
      background: ${euiTheme.colors.backgroundLightPrimary};
      color: ${euiTheme.colors.textPrimary};
      border-color: ${euiTheme.colors.primary};
    }
    pre,
    code {
      font-family: ${euiTheme.font.familyCode};
    }
    pre {
      margin: 0 0 ${euiTheme.size.base};
      background: ${euiTheme.colors.backgroundBaseSubdued};
      color: ${euiTheme.colors.textParagraph};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      padding: ${euiTheme.size.m};
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .scenario-card pre,
    .nvidia-btn-host[data-kind~='supplementary-scope'] pre,
    #exact-test-records pre {
      max-block-size: 32rem;
      overflow: auto;
    }
    p code,
    li code,
    td code {
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border-radius: ${euiTheme.border.radius.small};
      padding: 0 ${euiTheme.size.xs};
    }
    summary {
      cursor: pointer;
      color: ${euiTheme.colors.textPrimary};
      font-weight: ${euiTheme.font.weight.bold};
    }
    details {
      margin-block: ${euiTheme.size.base};
    }
    details > :not(summary) {
      margin-top: ${euiTheme.size.base};
    }
    .calc-advanced,
    .calc-formula,
    .calc-evidence,
    .calc-export {
      margin-top: ${euiTheme.size.l};
    }
    .calc-advanced > :not(summary),
    .calc-formula > :not(summary),
    .calc-evidence > :not(summary) {
      margin-top: ${euiTheme.size.l};
    }
    img,
    svg:not(.euiIcon) {
      max-inline-size: 100%;
      block-size: auto;
    }
    .architecture text,
    .plot-card text,
    #gpu-busy-plot text,
    #gpu-secondary-plot text {
      fill: ${euiTheme.colors.textParagraph} !important;
    }
    ${plotSeries}
    .architecture [fill='#eff5f7'],
    .architecture [fill='#f3f6f8'],
    .architecture [fill='#eff6f7'],
    .architecture [fill='#e2f1e9'] {
      fill: ${euiTheme.colors.backgroundBaseSubdued} !important;
    }
    .architecture [stroke='#b2c9d1'],
    .architecture [stroke='#aabfc9'],
    .architecture [stroke='#68818c'] {
      stroke: ${euiTheme.colors.borderBasePlain} !important;
    }
    .architecture [fill='#68818c'] {
      fill: ${euiTheme.colors.textSubdued} !important;
    }
    .architecture [stroke='#5c959b'],
    .architecture [stroke='#3b8260'] {
      stroke: ${euiTheme.colors.borderBasePrimary} !important;
    }
    .setup-figure text {
      font-family: ${euiTheme.font.family} !important;
      fill: ${euiTheme.colors.textHeading} !important;
    }
    .setup-figure [fill='#516b76'] {
      fill: ${euiTheme.colors.textSubdued} !important;
    }
    .setup-figure [fill='#edf5fa'] {
      fill: ${euiTheme.colors.backgroundLightPrimary} !important;
    }
    .setup-figure [fill='#eff7f6'] {
      fill: ${euiTheme.colors.backgroundLightNeutral} !important;
    }
    .setup-figure [fill='#f6f9f6'] {
      fill: ${euiTheme.colors.backgroundBaseSubdued} !important;
    }
    .setup-figure [fill='#e7f2ef'] {
      fill: ${euiTheme.colors.backgroundBasePlain} !important;
    }
    .setup-figure [fill='#e9f2df'] {
      fill: ${euiTheme.colors.backgroundLightSuccess} !important;
    }
    .setup-figure [fill='#183542'] {
      fill: ${euiTheme.colors.textHeading} !important;
    }
    .setup-figure [fill='#527983'] {
      fill: ${euiTheme.colors.textSubdued} !important;
    }
    .setup-figure [stroke] {
      stroke: ${euiTheme.colors.borderBasePlain} !important;
    }
    .setup-figure [stroke='#527983'] {
      stroke: ${euiTheme.colors.textSubdued} !important;
    }
    .case-heading {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: ${euiTheme.size.l};
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      padding: ${euiTheme.size.l};
    }
    .scenario-card {
      padding: 0;
      overflow: hidden;
    }
    .case-kicker {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: ${euiTheme.size.s};
    }
    .case-worker {
      background: ${euiTheme.colors.backgroundLightPrimary};
      color: ${euiTheme.colors.textPrimary};
      border-color: transparent;
    }
    .case-kicker .evidence-tag {
      background: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textParagraph};
    }
    .case-heading h3 {
      margin: ${euiTheme.size.base} 0 0;
      color: ${euiTheme.colors.textHeading};
      line-height: 1.3;
    }
    .case-preview {
      margin: ${euiTheme.size.xs} 0 0;
    }
    .case-id {
      color: ${euiTheme.colors.textSubdued};
      font-size: 12px;
      text-align: end;
    }
    .case-compare-details > summary {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: ${euiTheme.size.s} ${euiTheme.size.l};
      padding: ${euiTheme.size.m} ${euiTheme.size.l};
    }
    .case-content {
      padding: ${euiTheme.size.s} 0 ${euiTheme.size.l};
    }
    .case-evidence {
      padding-inline: 0;
    }
    .case-links {
      margin-top: ${euiTheme.size.l};
    }
    .supplementary-links {
      margin-block: ${euiTheme.size.s} ${euiTheme.size.m};
    }
    .supplementary-links > section > strong {
      display: block;
      margin-bottom: ${euiTheme.size.xs};
    }
    .supplementary-links .case-links {
      margin-top: 0;
      gap: 0;
      align-items: center;
    }
    .supplementary-links .case-links > a + a::before {
      content: '•';
      display: inline-block;
      margin-inline: ${euiTheme.size.s};
      color: ${euiTheme.colors.textParagraph};
      text-decoration: none;
    }
    /* Comparison tables: a rule under the header row, and matching column widths in the addenda */
    table.result-criteria thead tr > th,
    table.result-metrics thead tr > th {
      border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain} !important;
    }
    .supplementary-comparison .criteria-wrap,
    .supplementary-comparison .metric-table-wrap {
      inline-size: 100%;
      max-inline-size: none;
    }
    .supplementary-comparison table.result-criteria,
    .supplementary-comparison table.result-metrics {
      inline-size: 100%;
      table-layout: fixed;
    }
    .supplementary-comparison table.result-criteria th:first-child,
    .supplementary-comparison table.result-metrics th:first-child {
      inline-size: 45%;
    }
    /* Timing disclosure inside the comparison callout */
    [data-callout] .nvidia-btn-host {
      padding-block: ${euiTheme.size.xs} 0;
    }
    [data-callout] dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: ${euiTheme.size.xs} ${euiTheme.size.base};
      margin: 0 0 ${euiTheme.size.m};
    }
    [data-callout] dt {
      font-weight: ${euiTheme.font.weight.semiBold};
      color: ${euiTheme.colors.textHeading};
    }
    [data-callout] dd {
      margin: 0;
    }
    [data-callout] .nvidia-acc-box > p:last-child {
      margin: 0;
      font-size: ${euiTheme.base * 0.875}px;
      color: ${euiTheme.colors.textSubdued};
    }
    /* Evidence, original answers and measurement notes */
    .lane-evidence {
      min-inline-size: 0;
      border-inline-start: ${euiTheme.border.width.thick} solid ${euiTheme.colors.success};
      padding-inline-start: ${euiTheme.size.base};
    }
    .evidence-grid > .lane-evidence:nth-child(2) {
      border-inline-start-color: ${euiTheme.colors.accent};
    }
    /* Addenda: "Expected facts, comparison limits and exact results" */
    .nvidia-btn-host[data-kind~='supplementary-scope'] h4 {
      margin: ${euiTheme.size.base} 0 ${euiTheme.size.xs};
      font-size: ${euiTheme.base}px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textHeading};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] h5 {
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.xs};
      font-size: ${euiTheme.base}px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textHeading};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] p,
    .nvidia-btn-host[data-kind~='supplementary-scope'] li,
    .nvidia-btn-host[data-kind~='supplementary-scope'] dd {
      overflow-wrap: anywhere;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] ul {
      margin: 0 0 ${euiTheme.size.base};
      padding-inline-start: ${euiTheme.size.l};
      list-style: disc;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] li + li {
      margin-top: ${euiTheme.size.xs};
    }
    .nvidia-shared-box {
      padding: ${euiTheme.size.base};
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
    }
    .nvidia-shared-box > :first-child {
      margin-top: 0 !important;
    }
    .nvidia-shared-box > :last-child {
      margin-bottom: 0 !important;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid {
      margin-top: ${euiTheme.size.l};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid > section {
      min-inline-size: 0;
      border-inline-start: ${euiTheme.border.width.thick} solid ${euiTheme.colors.success};
      padding-inline-start: ${euiTheme.size.base};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid > section:nth-child(2) {
      border-inline-start-color: ${euiTheme.colors.accent};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid > section > h4 {
      margin-top: 0;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid > section > p {
      margin: 0 0 ${euiTheme.size.s};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid ul {
      list-style: none;
      padding-inline-start: 0;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] .evidence-grid ul > li {
      margin-top: 0;
      padding-block: ${euiTheme.size.s};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] dl.facts {
      display: block;
      margin: 0;
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] dl.facts > dt {
      margin: ${euiTheme.size.xs} 0 0;
      font-size: ${euiTheme.base * 0.8125}px;
      font-weight: ${euiTheme.font.weight.semiBold};
      color: ${euiTheme.colors.textSubdued};
    }
    .nvidia-btn-host[data-kind~='supplementary-scope'] dl.facts > dd {
      margin: 0 0 ${euiTheme.size.xs};
    }
    .lane-evidence > h4 {
      display: inline-block;
      margin: 0 ${euiTheme.size.s} ${euiTheme.size.s} 0;
    }
    .lane-evidence > h4 + p {
      display: inline-block;
      margin: 0;
      padding: ${euiTheme.size.xxs} ${euiTheme.size.s};
      border-radius: ${euiTheme.border.radius.small};
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      font-size: ${euiTheme.base * 0.8125}px;
      color: ${euiTheme.colors.textSubdued};
    }
    .lane-evidence > h4 + p > strong {
      font-weight: ${euiTheme.font.weight.regular};
    }
    .lane-evidence > h5 {
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.xs};
      font-size: ${euiTheme.base}px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textHeading};
    }
    .lane-evidence > p:nth-of-type(2) > strong {
      display: block;
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.xs};
      font-size: ${euiTheme.base}px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textHeading};
    }
    .lane-evidence p,
    .lane-evidence li,
    .lane-evidence dd {
      overflow-wrap: anywhere;
    }
    .review-findings,
    .lane-evidence .review-findings,
    .nvidia-btn-host[data-kind~='supplementary-scope'] .review-findings {
      list-style: none;
      margin: 0 0 ${euiTheme.size.base};
      padding: 0;
    }
    .review-findings > li,
    .lane-evidence .review-findings > li,
    .nvidia-btn-host[data-kind~='supplementary-scope'] .review-findings > li {
      margin: 0;
      padding-block: ${euiTheme.size.m};
      border-top: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    .review-finding-label {
      display: block;
      margin-bottom: ${euiTheme.size.xs};
      color: ${euiTheme.colors.textHeading};
      font-size: ${euiTheme.base * 0.875}px;
      font-weight: ${euiTheme.font.weight.semiBold};
      line-height: 1.4;
    }
    .review-finding-text,
    .lane-evidence .review-finding-text {
      margin: 0;
      text-align: start;
      font-weight: ${euiTheme.font.weight.regular};
      line-height: 1.5;
    }
    .review-finding-scope,
    .lane-evidence .review-finding-scope {
      margin: ${euiTheme.size.s} 0 0;
      font-size: ${euiTheme.base * 0.8125}px;
      line-height: 1.5;
      text-align: start;
      color: ${euiTheme.colors.textSubdued};
    }
    .lane-evidence ul {
      margin: 0 0 ${euiTheme.size.base};
      padding-inline-start: ${euiTheme.size.l};
      list-style: disc;
    }
    .lane-evidence dl.facts {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      margin: 0 0 ${euiTheme.size.base};
    }
    .lane-evidence dl.facts > dt,
    .lane-evidence dl.facts > dd {
      margin: 0;
      padding-block: ${euiTheme.size.s};
      border-bottom: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
    }
    .lane-evidence dl.facts > dt {
      padding-inline-end: ${euiTheme.size.base};
      white-space: nowrap;
    }
    .lane-evidence dl.facts > dd {
      text-align: end;
      font-weight: ${euiTheme.font.weight.semiBold};
      color: ${euiTheme.colors.textHeading};
    }
    .facts {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    .facts > dd {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    .facts .facts {
      display: block;
    }
    .facts .facts > dt,
    .facts .facts > dd {
      white-space: normal;
      text-align: start;
    }
    div.nvidia-btn-host[data-group] {
      margin-top: ${euiTheme.size.s};
      padding: 0;
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      overflow: hidden;
    }
    div.nvidia-btn-host[data-group] .euiAccordion__triggerWrapper {
      padding: ${euiTheme.size.s} ${euiTheme.size.m};
      background: ${euiTheme.colors.backgroundBaseSubdued};
    }
    div.nvidia-btn-host[data-group] .euiAccordion__childWrapper > div,
    div.nvidia-btn-host[data-group] .nvidia-acc-box {
      padding: ${euiTheme.size.m};
    }
    .ui-evidence-card h4 {
      margin: 0 0 ${euiTheme.size.base};
    }
    .ui-evidence-cards.ui-evidence-screens {
      display: flex;
      flex-direction: column;
      gap: 24px;
      grid-template-columns: none;
    }
    .ui-evidence-screen {
      background: ${euiTheme.colors.backgroundBasePlain};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
      padding: ${euiTheme.size.l};
    }
    .ui-evidence-screen-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: ${euiTheme.size.m};
      margin-bottom: ${euiTheme.size.m};
    }
    .ui-evidence-screen-header h4 {
      margin: 0;
      font-size: ${euiTheme.base * 0.875}px;
      font-weight: ${euiTheme.font.weight.semiBold || euiTheme.font.weight.medium};
      color: ${euiTheme.colors.textHeading};
    }
    .ui-compare-side {
      appearance: none;
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      background: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textPrimary};
      font: inherit;
      font-size: ${euiTheme.size.m};
      font-weight: ${euiTheme.font.weight.medium};
      padding: ${euiTheme.size.xs} ${euiTheme.size.m};
      cursor: pointer;
      &:hover:not(:disabled) {
        background: ${euiTheme.colors.backgroundBaseInteractiveHover || euiTheme.colors.lightShade};
      }
      &:focus-visible {
        outline: 2px solid ${euiTheme.colors.primary};
        outline-offset: 2px;
      }
      &:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
    }
    .ui-evidence-screen-lanes {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${euiTheme.size.l};
    }
    .ui-evidence[data-lane-filter='NIM'] .ui-evidence-card[data-lane='Frontier'],
    .ui-evidence[data-lane-filter='Frontier'] .ui-evidence-card[data-lane='NIM'] {
      display: none;
    }
    .ui-evidence[data-lane-filter='NIM'] .ui-evidence-screen-lanes,
    .ui-evidence[data-lane-filter='Frontier'] .ui-evidence-screen-lanes {
      grid-template-columns: 1fr;
    }
    .ui-evidence-worker-links a[aria-current='true'] {
      color: ${euiTheme.colors.textPrimary};
      font-weight: ${euiTheme.font.weight.semiBold || euiTheme.font.weight.medium};
    }
    .expected-strip {
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.control};
      padding: ${euiTheme.size.m};
    }
    .calc-user-input {
      display: grid;
      grid-template-columns: auto 145px minmax(0, 1fr);
      align-items: center;
      gap: ${euiTheme.size.base};
      margin: ${euiTheme.size.l} 0 ${euiTheme.size.m};
      padding: ${euiTheme.size.l};
      background: ${euiTheme.colors.backgroundBaseSubdued};
      border: ${euiTheme.border.width.thin} solid ${euiTheme.colors.borderBasePlain};
      border-radius: ${euiTheme.border.radius.panel};
    }
    .calc-user-input > label {
      display: block;
      font-size: 17px;
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textHeading};
    }
    .calc-user-number {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .calc-user-number input {
      inline-size: 90px;
      min-block-size: 54px;
      padding: 10px 8px;
      text-align: center;
      font-size: 27px;
      font-weight: ${euiTheme.font.weight.bold};
      line-height: 1;
      font-variant-numeric: tabular-nums;
      background: ${euiTheme.colors.backgroundBasePlain};
      color: ${euiTheme.colors.textHeading};
    }
    .calc-user-number > span {
      font-size: 14px;
      color: ${euiTheme.colors.textSubdued};
    }
    .calc-user-slider {
      min-inline-size: 0;
    }
    .calc-user-slider input {
      inline-size: 100%;
      block-size: 24px;
      margin: 0;
      padding: 0;
      border: none;
      background: transparent;
      accent-color: ${euiTheme.colors.primary};
    }
    .calc-user-slider > div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 2px;
      font-size: 12px;
      color: ${euiTheme.colors.textSubdued};
    }
    .calc-user-slider output {
      font-weight: ${euiTheme.font.weight.bold};
      color: ${euiTheme.colors.textPrimary};
    }
    .calc-user-input > p {
      grid-column: 1 / -1;
      margin: 0;
      font-size: 13px;
      color: ${euiTheme.colors.textSubdued};
    }
    .calc-assumptions-summary {
      margin: ${euiTheme.size.s} 0 ${euiTheme.size.m};
      font-size: 14px;
      line-height: 1.5;
      color: ${euiTheme.colors.textParagraph};
    }
    #readable-results-print,
    .ui-evidence-print-plates,
    .calc-print-options,
    .print-scenario {
      display: none;
    }
    [hidden] {
      display: none !important;
    }
    @media (max-width: 1199px) {
      .timing-lanes,
      .evidence-grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .case-heading {
        flex-direction: column;
        gap: ${euiTheme.size.s};
      }
      .case-heading > div {
        min-inline-size: 0;
      }
      .case-id {
        max-inline-size: 100%;
        overflow-wrap: anywhere;
        text-align: start;
      }
    }
    @media (max-width: ${euiTheme.breakpoint.m}px) {
      header,
      .section-heading,
      .page-title,
      .setup-title,
      .ui-evidence-heading,
      .page-footer {
        display: block;
      }
      .plot-grid,
      .calc-layout,
      .case-observations,
      .case-costs,
      .evidence-grid,
      .ui-evidence-cards,
      .worker-comparison,
      .calc-option-grid,
      .scenario-toolbar,
      .supplementary-links {
        grid-template-columns: 1fr;
      }
      .calc-user-input {
        grid-template-columns: minmax(0, 1fr) 160px;
      }
      .calc-user-slider {
        grid-column: 1 / -1;
      }
      #score-anchor-table dd {
        white-space: normal;
      }
      .calc-option .gpu-traffic-jump {
        margin-inline-start: 0;
      }
    }
  `;

  useEffect(() => {
    let cancelled = false;
    Promise.resolve(publicReportHtml)
      .then((html) => {
        if (cancelled) return;
        const next = reportMarkup(html);
        setCaptures(next.captures);
        setSizingData(next.sizingData);
        setCallouts(next.callouts);
        setVersions(next.versions);
        setMarkup(next.html);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.__nvidiaScrollTo = scrollToId;
    return () => {
      if (window.__nvidiaScrollTo === scrollToId) delete window.__nvidiaScrollTo;
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!markup || !root || scriptsRan.current) return undefined;
    scriptsRan.current = true;
    root.querySelectorAll('script').forEach((old) => {
      if (old.type === 'application/json') return;
      const script = document.createElement('script');
      script.text = old.textContent;
      old.replaceWith(script);
    });
    root.querySelectorAll('#score-anchor-table dt').forEach((dt) => {
      const value = Number.parseFloat(dt.textContent);
      dt.classList.add(value >= 9 ? 'grade-green' : value >= 7 ? 'grade-amber' : 'grade-red');
    });
    setExplainerSlot(root.querySelector('#explainer-slot'));
    setSizingSlot(root.querySelector('#sizing-slot'));
    setVersionsSlot(root.querySelector('#architecture-versions-slot'));
    setCalloutSlots([...root.querySelectorAll('[data-callout-slot]')]);

    let hash = window.location.hash.replace(/^#/, '');
    try {
      hash = decodeURIComponent(hash);
    } catch {
      hash = window.location.hash.replace(/^#/, '');
    }
    if (hash) {
      requestAnimationFrame(() => scrollToId(hash));
    }
    return undefined;
  }, [markup]);

  const openLightbox = (index, lane, focusEl) => {
    returnFocusRef.current = focusEl || null;
    setLightboxLane(lane);
    setScreenIndex(index < 0 ? 0 : index);
    setLightboxOpen(true);
  };

  const syncWorkerTab = (screen) => {
    const root = rootRef.current;
    if (!root || !screen?.worker) return;
    const worker = screen.worker;
    root.querySelectorAll('.ui-evidence-worker-links a').forEach((link) => {
      const match = link.getAttribute('href') === `#ui-worker-${worker.toLowerCase()}` || link.textContent.trim() === worker;
      if (match) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  };

  useEffect(() => {
    const root = rootRef.current;
    if (!markup || !root) return undefined;
    const onClick = (event) => {
      const compare = event.target.closest?.('.ui-compare-side');
      if (compare && root.contains(compare)) {
        event.preventDefault();
        event.stopPropagation();
        const screenId = compare.dataset.screenId || '';
        const index = screens.findIndex((screen) => screen.id === screenId);
        openLightbox(index, SIDE_BY_SIDE, compare);
        return;
      }

      const link = event.target.closest?.('a, .ui-image-open');
      if (!link || !root.contains(link)) return;

      if (link.classList?.contains('ui-image-open')) {
        event.preventDefault();
        event.stopPropagation();
        const figure = link.closest('.ui-evidence-card');
        const raw =
          (figure?.id || '').replace(/^ui-capture-/, '') ||
          (link.getAttribute('href') || '').replace(/^#?ui-capture-/, '');
        const lane = figure?.dataset.lane || (raw.includes('-frontier-') ? 'Frontier' : 'NIM');
        const base = raw.replace(/-nim-/g, '-').replace(/-frontier-/g, '-');
        const index = screens.findIndex((screen) => screen.id === base);
        openLightbox(index, lane, link);
        return;
      }

      const href = link.getAttribute('href') || '';
      if (href.startsWith('#') && document.getElementById(href.slice(1))) {
        event.preventDefault();
        scrollToId(href.slice(1));
      }
    };
    root.addEventListener('click', onClick, true);
    return () => root.removeEventListener('click', onClick, true);
  }, [markup, screens]);

  return (
    <EvalPage
      colorMode={colorMode}
      onToggleColorMode={onToggleColorMode}
      page="nvidia/"
      restrictWidth
      omitHeader
      headerProps={{ overlay: true, elevateOnScroll: true, contentInset: true }}
      hero={<NvidiaHero titleRef={titleRef} />}
      title="NVIDIA NIM report"
      description="AlertZero evaluated by Elastic and validated by NVIDIA: results, workload planning, setup, and public evidence."
    >
      {error ? (
        <LoadError message={error} />
      ) : !markup ? (
        <Loading />
      ) : (
        <div css={pageCss} data-test-subj="nvidia-page">
          <div className="nvidia-columns">
            <SideTrack
              activeId={activeId}
              activeStageId={activeStageId}
              onJump={scrollToId}
              onJumpStage={jumpToSetupStage}
            />
            <div className="nvidia-content">
              <div ref={rootRef} className="nvidia-report" css={reportCss} data-test-subj="nvidia-report" dangerouslySetInnerHTML={{ __html: markup }} />
              {explainerSlot ? createPortal(<GpuTrafficExplainer />, explainerSlot) : null}
              {versionsSlot && versions.length
                ? createPortal(
                    <EuiFlexGroup gutterSize="s" wrap responsive={false} data-test-subj="nvidia-versions">
                      {versions.map((item) => (
                        <EuiFlexItem grow={false} key={item}>
                          <EuiCode>{item}</EuiCode>
                        </EuiFlexItem>
                      ))}
                    </EuiFlexGroup>,
                    versionsSlot
                  )
                : null}
              <ReportButtons rootRef={rootRef} ready={Boolean(markup)} />
              <ReportAccordions rootRef={rootRef} ready={Boolean(markup)} />
              <ReportCallouts rootRef={rootRef} ready={Boolean(markup)} />
              <ReportGpuControls rootRef={rootRef} ready={Boolean(markup)} />
              {calloutSlots.map((slot) => {
                const c = callouts[Number(slot.getAttribute('data-callout-slot'))];
                return c ? createPortal(<ReportCallOut {...c} />, slot, slot.getAttribute('data-callout-slot')) : null;
              })}
              {sizingSlot && sizingData ? createPortal(<NvidiaSizing {...sizingData} />, sizingSlot) : null}
              <DownloadsSection />
            </div>
          </div>
          <BackToTop titleRef={titleRef} />
          <NvidiaLightbox
            open={lightboxOpen}
            onClose={() => setLightboxOpen(false)}
            screens={screens}
            screenIndex={screenIndex}
            onScreenIndex={setScreenIndex}
            initialLane={lightboxLane}
            onScreenChange={syncWorkerTab}
            returnFocusRef={returnFocusRef}
          />
        </div>
      )}
    </EvalPage>
  );
}
