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
