#!/usr/bin/env python3
"""Regenerate public download archives and hashes after building the static UI."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT=Path(__file__).resolve().parents[1]
NVIDIA=ROOT/'nvidia'
EXCLUDED={'FILE-MANIFEST.json','PUBLICATION-MANIFEST.json','alertzero-customer-brief-html.zip'}
PUBLIC_ROOT_FILENAMES=('index.html','README.md','VALIDATION.md','STYLE-AUDIT.md','PUBLIC-SANITIZATION-AUDIT.json')

PRIVATE_DIRECTORIES={'private','secrets','.secrets','__pycache__'}
PRIVATE_FILENAMES={
    '.env','.netrc','.npmrc','id_rsa','id_ed25519',
    'credentials.json','credentials.toml','secrets.json','secrets.env',
    'gateway.env','ngc.env',
}

def public_path_rejection(relative_path, is_symlink=False):
    """Reject private/ignored inputs by name without reading their contents."""
    path=Path(relative_path)
    if is_symlink:
        return 'symlink'
    if path.is_absolute() or '..' in path.parts:
        return 'path outside the publication tree'
    parts=[part.lower() for part in path.parts]
    if any(part in PRIVATE_DIRECTORIES for part in parts):
        return 'private directory or Python cache'
    name=path.name.lower()
    if name in PRIVATE_FILENAMES or (name.startswith('.env.') and name!='.env.example'):
        return 'private environment or credential file'
    if path.suffix.lower() in {'.pem','.key','.pyc','.pyo'}:
        return 'ignored key material or Python bytecode'
    return None

def validate_public_inputs():
    """Fail closed before generated manifests or archives can include private files.

    Only inspect the trees copied into the public bundle. Development caches in
    ui/ or scripts/ are outside that bundle and do not belong in this scan.
    """
    rejected=[]
    roots=[ROOT/name for name in PUBLIC_ROOT_FILENAMES]+[ROOT/'assets',NVIDIA]
    for root in roots:
        reason=public_path_rejection(root.relative_to(ROOT),root.is_symlink())
        if reason:
            rejected.append((root.relative_to(ROOT).as_posix(),reason))
            continue
        if not root.exists():
            continue
        for path in root.rglob('*'):
            relative=path.relative_to(ROOT)
            reason=public_path_rejection(relative,path.is_symlink())
            if reason:
                rejected.append((relative.as_posix(),reason))
    if rejected:
        details='; '.join(f'{path} ({reason})' for path,reason in sorted(rejected)[:12])
        raise ValueError('Public packaging refused private or unsafe inputs: '+details)

def digest(path):
    return {'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}

def write_json(path,data):path.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')

def zip_files(path, files, base, prefix=''):
    # Check the tree and explicit members before opening the output archive.
    validate_public_inputs()
    files=list(files)
    for f in files:
        reason=public_path_rejection(f.relative_to(ROOT),f.is_symlink())
        if reason:
            raise ValueError('Public packaging refused unsafe archive member: '+f.relative_to(ROOT).as_posix()+' ('+reason+')')
    with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for f in sorted(files):
            entry=zipfile.ZipInfo(prefix+f.relative_to(base).as_posix(),date_time=(2026,11,30,0,0,0))
            entry.compress_type=zipfile.ZIP_DEFLATED
            entry.external_attr=(f.stat().st_mode & 0xFFFF) << 16
            z.writestr(entry,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)

def prepare_kit():
    validate_public_inputs()
    kit=NVIDIA/'customer-setup'
    kit_manifest=kit/'KIT-MANIFEST.json'
    write_json(kit_manifest,{
        'schema':'public-customer-setup-kit/v1','edition':'sanitized public',
        'qualification':'Extracted restored baseline; portable kit checked offline, not clean-host deployed.',
        'files':{f.relative_to(kit).as_posix():digest(f) for f in sorted(kit.rglob('*')) if f.is_file() and f!=kit_manifest}
    })
    zip_files(NVIDIA/'alertzero-customer-setup.zip',[f for f in kit.rglob('*') if f.is_file()],NVIDIA)
    return NVIDIA/'alertzero-customer-setup.zip'

def build():
    prepare_kit()
    # This manifest deliberately excludes itself, publication metadata and the containing ZIP.
    files={f.relative_to(NVIDIA).as_posix():digest(f) for f in sorted(NVIDIA.rglob('*')) if f.is_file() and f.name not in EXCLUDED}
    write_json(NVIDIA/'FILE-MANIFEST.json',{
        'schema':'nvidia-public-file-manifest/v1','edition':'sanitized public',
        'note':'Hashes describe public derivatives. Source hashes retained in evidence describe original private records.',
        'exclusions':sorted(EXCLUDED),'files':files
    })
    runtime=[ROOT/name for name in PUBLIC_ROOT_FILENAMES]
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
