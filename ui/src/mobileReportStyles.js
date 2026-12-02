import { css } from '@emotion/react';

/** Keep the document viewport-sized; only dense evidence tables scroll sideways. */
export function mobileReportStyles(euiTheme) {
  return css`
    @media (max-width: 767px) {
      .nvidia-columns {
        flex-direction: column;
        align-items: stretch;
        gap: ${euiTheme.size.l};
      }
      .nvidia-content,
      .nvidia-report,
      .nvidia-sec,
      .nvidia-sec-body {
        inline-size: 100%;
        max-inline-size: 100%;
        min-inline-size: 0;
      }
      [data-test-subj='nvidia-side-track'] {
        position: static;
        inset: auto;
        flex: none;
        inline-size: 100%;
        max-inline-size: 100%;
        max-block-size: none;
        overflow: visible;
        padding-inline-end: 0;
      }
      [data-test-subj='nvidia-side-track'] nav > ul {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        column-gap: ${euiTheme.size.base};
      }
      [data-test-subj='nvidia-side-track'] nav > ul > li {
        min-inline-size: 0;
      }
      [data-test-subj='nvidia-side-track'] nav > ul > li:has(> ul) {
        grid-column: 1 / -1;
      }
      [data-test-subj='nvidia-side-track'] > div:last-child {
        flex-direction: row;
        flex-wrap: wrap;
      }
      [data-test-subj='nvidia-report'] {
        overflow-wrap: anywhere;
      }
      [data-test-subj='nvidia-report'] .vendor-logos {
        flex-wrap: wrap;
      }
      [data-test-subj='nvidia-report'] .print-page,
      [data-test-subj='nvidia-report'] .explorer-intro,
      [data-test-subj='nvidia-report'] .measurement-section,
      [data-test-subj='nvidia-report'] #scenario-explorer,
      [data-test-subj='nvidia-report'] #supplementary-controls,
      [data-test-subj='nvidia-report'] .setup-page,
      [data-test-subj='nvidia-report'] .supplementary-comparison,
      .nvidia-setup-stage-card {
        padding: ${euiTheme.size.base};
      }
      [data-test-subj='nvidia-report'] .nvidia-setup-stage-panel > .setup-page {
        padding: 0;
      }
      [data-test-subj='nvidia-report'] .architecture-wrap,
      [data-test-subj='nvidia-report'] .table-wrap,
      [data-test-subj='nvidia-report'] .criteria-wrap,
      [data-test-subj='nvidia-report'] .metric-table-wrap {
        max-inline-size: 100%;
        min-inline-size: 0;
        overflow-x: auto;
      }
      [data-test-subj='nvidia-report'] table:not([class*='eui']) {
        display: block;
        max-inline-size: 100%;
        overflow-x: auto;
      }
      [data-test-subj='nvidia-report'] .table-wrap > table,
      [data-test-subj='nvidia-report'] .criteria-wrap > table,
      [data-test-subj='nvidia-report'] .metric-table-wrap > table {
        display: table;
        max-inline-size: none;
        overflow: visible;
      }
      [data-test-subj='nvidia-report'] pre {
        max-inline-size: 100%;
        min-inline-size: 0;
        overflow-x: auto;
      }
      [data-test-subj='nvidia-report'] img,
      [data-test-subj='nvidia-report'] svg {
        max-inline-size: 100%;
      }
    }
  `;
}
