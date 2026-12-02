# Public release checks - 30 November 2026

- Latest merged source: `ad84111f6fbe72b2a36a265916244b824e849d35`. Original site and repository were not modified.
- Locked UI dependency install and production build passed. The standalone IIFE intentionally includes report data for offline use; Vite reports a large-chunk warning.
- Workload-math checks passed: measured units, reserve assumptions, boundary and invalid inputs, and absence of users/node/GPU scaling output.
- Browser checks passed in light and dark at 1000, 1280 and 1440 pixels, with no horizontal page overflow. One H1, functioning section navigation, scenario display and workload input updates were checked.
- Independent checks retained 69 scenarios, 69 original NIM ledger rows, 144 combined ledger records and four historical load profiles. Checked numeric measurements, token totals, timings and scores match the source.
- Public ZIP contents, nested setup ZIP, bundled UI and 33-page PDF were scanned for private environment links, original infrastructure identities, personal paths/emails and credential patterns. No matches were detected. Private screenshots and raw trace exports are omitted.
- PDF cover, metrics and setup pages were visually reviewed; all pages were reviewed in contact sheets. The PDF contains official logo assets, an architecture diagram, measured results, context findings, setup instructions and sanitized case summaries.
- The HTML ZIP contains the built UI, local assets and sanitized report data. File structure, archive integrity and local references were checked. The automated browser permits HTTP/HTTPS only, so opening the extracted `file://` entry directly was not browser-tested.

These checks validate the publication, not a new model configuration or benchmark. The 256K profile remains a proposed evaluation option. Historical candidate quality failures and the separately supplied NVIDIA AIPerf benchmark retain their stated limitations.

## Readability and fullscreen follow-up

- Attribution corrected throughout: evaluated by Elastic and validated by NVIDIA.
- Reviewed 125 exact authored-narrative display corrections and six assessment labels. No heuristic word splitting or rewriting of raw JSON/model answers is used.
- All numeric values and 219 retained model/output packets match the preceding report version. Authored operator-name references were anonymized in public derivatives.
- Expanded findings checked in light and dark at actual 1000, 1280 and 1440px viewports. Evidence stacks at 1000px and uses two columns where space permits; no page overflow was found.
- All 69 scenario-card headings checked at 1000px without clipping. Rubric descriptions wrap, historical table headers use explicit line breaks, and raw evidence scrolls internally.
- Rapid successive section jumps settle on the latest target; setup Next-stage navigation was checked.
- All nine fullscreen deployment/traffic combinations show the correct GPU count and preserve selection in the URL. Back navigation retains selection, and the legacy diagram URL redirects correctly.
- The eight-GPU fullscreen diagram fits at 1280x720. A 3840px viewport keeps the canvas centered at 1400px, with no horizontal overflow. Both themes were visually checked.
- Public setup archives now use deterministic ZIP metadata; embedded setup hashes and UI cache versions are synchronized during the build.

## Extended presentation audit

See [STYLE-AUDIT.md](STYLE-AUDIT.md) for defects, corrections, exact coverage and limits. All 69 comparison/main evidence panels and all 13 setup stages were exercised. The final preview also passed 760px page-width checks, a 390px full-screen diagram check, empty-filter feedback, EUI selection-state checks, bounded raw-evidence checks and a fresh console check. The 33-page PDF was regenerated and all pages were reviewed in contact sheets. Raw measurements and retained model outputs remain unchanged.

## Mobile loading follow-up — 2 December 2026

- Removed the mobile-only blocking splash and its unguarded session-storage dependency. The report rendered with both storage APIs denied in a sandboxed browser fixture. Color preference storage remains optional and guarded.
- Deferred nested EUI accordion initialization until its parent evidence disclosure is opened: 23 initial accordions instead of 133 in the preceding live release. This is an initialization count, not a measured memory or latency reduction. Evidence remains available on demand.
- Repeated the second AD comparison/evidence close-and-reopen cycle three times and the supplementary neutral Forensics cycle twice. Nested hosts, evidence order and shared wrappers were preserved.
- Actual viewport checks at 320, 390, 430, 768 and 1280 pixels reported matching document widths, with no page-wide horizontal overflow. Long export labels were shortened; filenames and exported data are unchanged.
- Checked calculator updates, setup Next-stage navigation, light/dark modes and an empty warning/error console in the final preview.
- HTTP checks found one normal HTTP-to-HTTPS redirect and a direct HTTPS 200 response. No root-page redirect or reload loop was found in source. The reported phone blank/reload behavior was not reproduced as a native browser process restart; verification used narrow Chromium viewports and a storage-denied sandbox, not native Safari.
- This change does not alter model outputs, measurements, setup files or the PDF. Production UI and offline HTML archive were rebuilt together.
