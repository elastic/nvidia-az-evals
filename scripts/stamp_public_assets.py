#!/usr/bin/env python3
"""Ensure a refreshed page requests the current built UI rather than a cached one."""
from pathlib import Path
import hashlib
import re
root=Path(__file__).resolve().parents[1]
version=hashlib.sha256((root/'assets/ui/leaderboard.js').read_bytes()).hexdigest()[:12]
for p in [root/'index.html',root/'nvidia/index.html']:
    text,count=re.subn(r'(assets/ui/leaderboard\.js)(?:\?[^"\']*)?',lambda m:m.group(1)+'?v='+version,p.read_text())
    if count!=1:raise ValueError('Expected one UI entry in '+p.name)
    p.write_text(text)
print('Stamped public UI version '+version)
