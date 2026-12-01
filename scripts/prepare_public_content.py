#!/usr/bin/env python3
"""Synchronize display-only prose and public setup hashes before bundling."""
import hashlib
import json
import re
from package_public import NVIDIA, prepare_kit

kit=prepare_kit()
kit_hash=hashlib.sha256(kit.read_bytes()).hexdigest()
kit_manifest=json.loads((NVIDIA/'customer-setup/KIT-MANIFEST.json').read_text())
presentation=json.loads((NVIDIA/'data/presentation-text.json').read_text())

def sync(data):
    setup=data['customer_setup']
    setup['kit_zip_sha256']=kit_hash
    setup['kit_manifest']=kit_manifest
    setup['kit_file_count']=len(kit_manifest['files'])+1
    return data

p=NVIDIA/'data/brief-data.json'
p.write_text(json.dumps(sync(json.loads(p.read_text())),indent=2,ensure_ascii=False)+'\n')
formatter='''<script id="presentation-formatters">
const __reportPresentation=PAYLOAD;
function reportDisplayText(value){
 if(typeof value!=='string')return value;
 return Object.prototype.hasOwnProperty.call(__reportPresentation.replacements,value)?__reportPresentation.replacements[value]:value;
}
</script>'''.replace('PAYLOAD',json.dumps(presentation,ensure_ascii=False,separators=(',',':')).replace('</','<\\/'))
for name in ['report.html','alertzero-customer-brief.html']:
    p=NVIDIA/name
    html=p.read_text()
    html=re.sub(r'<script id="presentation-formatters">[\s\S]*?</script>\s*','',html)
    html=html.replace('<script id="brief-data"',formatter+'\n<script id="brief-data"',1)
    pattern=r'(<script id="brief-data"[^>]*>)([\s\S]*?)(</script>)'
    def replace(match):
        body=json.dumps(sync(json.loads(match.group(2))),ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
        return match.group(1)+body+match.group(3)
    html,count=re.subn(pattern,replace,html,count=1)
    if count!=1:raise ValueError('Expected one embedded brief-data script in '+name)
    p.write_text(html)
print('Prepared exact-string narrative corrections and reproducible public setup hashes.')
