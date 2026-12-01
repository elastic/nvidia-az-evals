#!/usr/bin/env python3
"""Read-only fingerprint of a customer checkpoint; writes only a new output manifest."""
import argparse,datetime,hashlib,json,re
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--model-dir',type=Path,required=True)
p.add_argument('--revision',required=True,help='Pinned full 40-character Hugging Face Git commit')
p.add_argument('--output',type=Path,required=True)
a=p.parse_args()
if not re.fullmatch(r'[a-fA-F0-9]{40}',a.revision):p.error('--revision must be a full 40-character commit hash')
root=a.model_dir.resolve()
if not root.is_dir():p.error('model directory does not exist')
if a.output.exists():p.error('output already exists; choose a new manifest path')
files=[]
for path in sorted(root.rglob('*')):
    relative=path.relative_to(root)
    if any(part.startswith('.') for part in relative.parts) or not path.is_file():continue
    if path.is_symlink():p.error('checkpoint contains a symlink; materialize files before fingerprinting')
    digest=hashlib.sha256()
    with path.open('rb') as src:
        while chunk:=src.read(16*1024*1024):digest.update(chunk)
    files.append({'path':str(relative),'bytes':path.stat().st_size,'sha256':digest.hexdigest()})
if not any(f['path'].endswith('.safetensors') for f in files):p.error('no safetensors weights found')
manifest={'schema':'customer-model-file-fingerprint/v1','model_id':'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4','customer_pinned_hf_revision':a.revision.lower(),'recorded_at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'files':files,'note':'Hashes document these local bytes. They are not an independent NVIDIA signature or proof of equality to the historical benchmark checkpoint.'}
with a.output.open('x') as out:json.dump(manifest,out,indent=2);out.write('\n')
print(f'Wrote {len(files)} file fingerprints to {a.output}')
