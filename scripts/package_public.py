#!/usr/bin/env python3
"""Regenerate public download archives and hashes after building the static UI."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT=Path(__file__).resolve().parents[1]
NVIDIA=ROOT/'nvidia'
EXCLUDED={'FILE-MANIFEST.json','PUBLICATION-MANIFEST.json','alertzero-customer-brief-html.zip'}

def digest(path):
    return {'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}

def write_json(path,data):path.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')

def zip_files(path, files, base, prefix=''):
    with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for f in sorted(files):
            z.write(f,prefix+f.relative_to(base).as_posix())

def build():
    kit=NVIDIA/'customer-setup'
    kit_manifest=kit/'KIT-MANIFEST.json'
    write_json(kit_manifest,{
        'schema':'public-customer-setup-kit/v1','edition':'sanitized public',
        'qualification':'Extracted restored baseline; portable kit checked offline, not clean-host deployed.',
        'files':{f.relative_to(kit).as_posix():digest(f) for f in sorted(kit.rglob('*')) if f.is_file() and f!=kit_manifest}
    })
    zip_files(NVIDIA/'alertzero-customer-setup.zip',[f for f in kit.rglob('*') if f.is_file()],NVIDIA)
    # This manifest deliberately excludes itself, publication metadata and the containing ZIP.
    files={f.relative_to(NVIDIA).as_posix():digest(f) for f in sorted(NVIDIA.rglob('*')) if f.is_file() and f.name not in EXCLUDED}
    write_json(NVIDIA/'FILE-MANIFEST.json',{
        'schema':'nvidia-public-file-manifest/v1','edition':'sanitized public',
        'note':'Hashes describe public derivatives. Source hashes retained in evidence describe original private records.',
        'exclusions':sorted(EXCLUDED),'files':files
    })
    runtime=[ROOT/'index.html',ROOT/'README.md',ROOT/'VALIDATION.md',ROOT/'PUBLIC-SANITIZATION-AUDIT.json']
    runtime += [f for f in (ROOT/'assets').rglob('*') if f.is_file()]
    runtime += [f for f in NVIDIA.rglob('*') if f.is_file() and f.name not in {'alertzero-customer-brief-html.zip','PUBLICATION-MANIFEST.json'}]
    zip_path=NVIDIA/'alertzero-customer-brief-html.zip'
    zip_files(zip_path,runtime,ROOT,'nvidia-az-report/')
    write_json(NVIDIA/'PUBLICATION-MANIFEST.json',{
        'schema':'nvidia-standalone-public-publication/v1',
        'edition':'sanitized public','prepared_date':'2026-11-30',
        'report_url':'https://nvidia-az.secpms.co/',
        'repository':'https://github.com/elastic/nvidia-az-evals',
        'source_repository':'elastic/agentic-soc-eval-results',
        'source_commit':'ad84111f6fbe72b2a36a265916244b824e849d35',
        'scope':'Standalone NVIDIA report with NVIDIA technical-review revisions, measured-workload planner and sanitized public replacement downloads. Original site remains unchanged.',
        'privacy':'Private product captures, raw traces, cluster links, environment identities and local provenance paths omitted. See the sanitization audit.',
        'offline':'Extract the HTML ZIP and open nvidia-az-report/index.html. Report data is bundled locally; no inference, cluster credentials or live telemetry connections.',
        'artifacts':{f.name:digest(f) for f in [NVIDIA/'FILE-MANIFEST.json',NVIDIA/'alertzero-customer-brief.pdf',NVIDIA/'alertzero-customer-setup.zip',zip_path]},
        'bundle_files':len(runtime)
    })
    print(json.dumps({'manifest_files':len(files),'offline_bundle_files':len(runtime),'offline_zip_bytes':zip_path.stat().st_size}))

if __name__=='__main__':build()
