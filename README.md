# NVIDIA NIM × AlertZero evaluations

Standalone public report: **https://nvidia-az.secpms.co/**

**Evaluated by Elastic and validated by NVIDIA.**

This repository contains the sanitized public NVIDIA evaluation, migrated from the merged NVIDIA report in `elastic/agentic-soc-eval-results` at source commit `ad84111f6fbe72b2a36a265916244b824e849d35`. It preserves the latest EUI presentation while using a dedicated repository and Pages domain. The source site is not modified.

## What is included

- Two Ultra TP4 replicas on one eight-B200 node, routing architecture and setup guide.
- Six-worker synthetic functional scenario summaries and reviewer judgments.
- Exact measured input/output token counts, historical synthetic AD pipeline measurements and their limitations.
- A direct-workload planner in pipelines/hour, plus a separately identified NVIDIA-supplied raw serving benchmark.
- Authored synthetic golden fixtures, sanitized aggregate evidence and a portable configuration kit.

This is a **sanitized public edition**. Private deployment screenshots, raw agent trace exports, internal investigation/workflow links, deployment identities and local provenance paths are omitted. Identifiers in retained structured evidence are removed or pseudonymized. Prior private report PDFs/ZIPs and user-count/GPU-scaling projections are not published here. Public replacement downloads are generated from this edition. Public file hashes describe the sanitized files; retained source hashes refer to the original evidence, not byte identity with public derivatives.

The historical candidate load profiles were rolled back and all failed the historical quality gate. Their speed measurements are diagnostic synthetic AD workload observations, not a quality approval, a saturation limit or a customer SLA. No 2/4/8-GPU scaling curve or H100/H200 performance is established. NVIDIA's separate AIPerf result is supplied context; a matching retained local raw artifact was not available to independently audit it. See the report for full scope.

## Develop and build

Use a supported Node.js version and install the exact lockfile dependencies:

```sh
cd ui
npm ci
npm run build
cd ..
python3 -m http.server 8080
```

Open `http://localhost:8080/`. The `/nvidia/` entry remains available for compatibility. The site is static; it makes no inference or metrics requests and needs no cluster credentials.

The entry is `index.html`; React source is in `ui/src/`, built assets in `assets/ui/`, and report content/data/setup examples in `nvidia/`. `nvidia/report.html` supplies the report markup. `scripts/sanitize_public.py` documents the public-derivative transformation; apply it only to a fresh private-package working copy before preparing public derivatives, never to a running deployment. Generated public artifacts are inspected and manifested before publication.

The build synchronizes the public setup ZIP hash, applies an explicit display-only narrative map and stamps the UI URL with a content hash. Reviewer notes use readable labels; raw model outputs, measurements and source records are retained. The report markup is included in the built JavaScript so the download also works offline. Extract `nvidia/alertzero-customer-brief-html.zip` and open `nvidia-az-report/index.html`. Public run-link and screenshot omissions also apply to the offline bundle; it contains no private source package.

After editing sanitized content, rebuild the UI, generate the PDF with Python `reportlab`, then rebuild download archives and public hashes:

```sh
python3 scripts/build_public_pdf.py
python3 scripts/package_public.py
```

The full-screen inference diagram uses the same EUI component as the report at `index.html?view=traffic`; deployment and traffic-mode choices persist in the URL. The legacy diagram URL redirects to this view.

The PDF is a new public derivative containing the deployment diagram, measured results, context findings, complete setup text and sanitized case summaries. It replaces the prior private PDF; it is not a byte-identical export of the interactive page.

## GitHub Pages

Publish the repository root from the configured Pages branch. `CNAME` declares `nvidia-az.secpms.co`; DNS must point the custom subdomain to the Pages service and HTTPS must be enabled after domain validation. `.nojekyll` preserves static assets. Keep the generated UI bundle committed with source changes.

The customer setup kit is reconstructed from the tested/restored configuration and checked offline. It has not been installed on a second clean customer host. Customers must obtain the supported model/image entitlement, create their own credentials and complete workload and quality acceptance. The 256K setting is a candidate for representative replay, not an already validated replacement for the restored 1M baseline.

The presentation audit and release checks are recorded in [STYLE-AUDIT.md](STYLE-AUDIT.md) and [VALIDATION.md](VALIDATION.md).
