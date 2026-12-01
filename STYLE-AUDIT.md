# NVIDIA public report: presentation audit

Audit date: 30 November 2026. Scope: static report, interactive controls, full-screen traffic explainer, public PDF and portable downloads. This audit changes presentation and publication mechanics; it does not rerun inference benchmarks.

## Corrections

| Area | Defect | Change |
| --- | --- | --- |
| Attribution | Wording suggested a customer conducted the evaluation | Consistent “Evaluated by Elastic • Validated by NVIDIA” attribution |
| Authored prose | Joined words, compressed notes and machine-style assessment labels | 125 reviewed exact-string display corrections and six readable labels |
| Test comparisons | Timing notes squeezed into narrow definition-list columns | Full-width token/comparison sections; separate labeled timing entries |
| Findings | Repeated Severity/Finding/Scope fields obscured the result | Compact finding, assessment and scope lists |
| Responsive evidence | Intrinsic grid widths, long hashes and nested facts could spill | Constrained grid columns, wrapping nested metadata, stacked evidence at narrower widths |
| Raw evidence | Large JSON responses made expanded cards thousands of pixels tall | Bounded, internally scrollable raw evidence; complete data retained |
| Setup guide | Doubled vertical gaps, suppressed list markers and conflicting printed page counters | Consistent stage spacing, restored bullets/numbers, web-specific counter removal |
| Filters | “Show 0 more records” could remain visible; selected state was not exposed correctly | Hidden-state synchronization and native EUI toggle state |
| Evidence access | Empty headings and link disclosures remained after public sanitization | Empty controls removed; explicit public-edition scope note retained |
| Navigation | Earlier scroll-settling could override a newer section jump | Latest target wins; user scrolling cancels settling |
| Full-screen diagram | Legacy canvas stretched across the viewport | Same bounded EUI component as the main report, centered on wide screens |
| Diagram controls | Redundant header/intro; inconsistent selection semantics | Compact header, native EUI toggle groups, preserved URL choices |
| Phone-width diagram | Replica status text could spill between cards | Wrapping status chips; no horizontal overflow at 390px |
| Runtime | Screenshot-filter script expected private-edition controls | Guard absent public-edition controls; fresh-build console checked |
| Download portability | A parent folder named “nvidia” could change relative link resolution | Entry-point depth declared explicitly, independent of parent folder names |
| Publication | Rebuilds could retain stale UI cache URLs or differing ZIP timestamps | Content-hash asset versions and deterministic archive metadata |
| Packaging | Future ignored private files or symlinks could be swept into an archive | Preflight rejects secret paths, key material, caches and symlinks |

## Verification performed

- Opened the comparison and main evidence panels for all 69 records. Checked all expanded record layouts at 1280px; no content overflow was detected. Reviewed narrower evidence layouts and corrected nested metadata wrapping.
- Reviewed representative results, findings, score rubric, historical-load disclosures and planner in light and dark themes at 1000, 1280 and 1440px. Checked page width and visible headings at the supported 760px minimum desktop width.
- Traversed all 13 interactive setup stages. Checked stage transitions, restored decimal lists, absence of printed web counters and visible-page width.
- Checked worker filtering, zero-result search feedback and pagination completion; “Show 0 more records” is hidden.
- Exercised all nine deployment/traffic combinations in the full-screen explainer. Checked URL selection, return navigation and the legacy redirect. The complete eight-GPU view fits a 1280×720 viewport; the canvas remains centered at 1400px on a 3840px viewport. Checked the 390px layout and both themes.
- Checked fresh release-build console output, visible images, raw JSON height constraints and representative keyboard/selection semantics. No console errors or broken visible images were observed in the final preview.
- Regenerated the 33-page PDF and reviewed every page in contact sheets, with enlarged cover, metrics and appendix spot checks.
- Compared retained evidence with the preceding publication: all 219 selected output packets and 319,112 numeric values remain unchanged. All 69 cases remain. Display substitutions do not target retained output packets.
- Rebuilt and checked public download manifests, archive integrity, nested setup hashes and public-data redaction. The site and ZIP contain no live inference or cluster connections.

## Limits

Layout checks combine browser interactions, DOM measurements and representative visual review; they are not a claim of accessibility certification or pixel-by-pixel review on every browser/device. Raw model answers can retain original awkward wording because the evidence is preserved. The browser automation environment permits HTTP/HTTPS only, so the extracted file:// entry was checked structurally rather than opened by this browser. A large production-bundle warning remains because report data and the UI are bundled for offline use.
