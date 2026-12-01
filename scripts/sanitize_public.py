#!/usr/bin/env python3
"""Prepare a public edition from the retained private evaluation package.

Run from this checkout; there is no network access and the source checkout is
never read or modified. Original evidence remains in the private source report.
"""
from __future__ import annotations
import argparse, base64, collections, csv, hashlib, io, json, re, shutil
from pathlib import Path
from lxml import html

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / 'nvidia'
AUDIT = collections.Counter()
PRIVATE_DOMAIN = re.compile(r'https?://[^\s<>"\'\\]*(?:elastic-cloud\.com|ngrok-free\.(?:dev|app))[^\s<>"\'\\]*', re.I)
LOCAL_PATH = re.compile(r'/Users/[^\s<>"\'\\]+')
UUID = re.compile(r'\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b',re.I)
IDENTITY_KEY = re.compile(r'^(?:(?:root_|parent_|native_child_|step_|agent_|workflow_|batch_|analysis_|package_|package_step_)?execution(?:_id|_uuid)|conversation_id|investigation_id|trace_id|span_id|parent_span_id|connectorId|connector_id|connector_ids|recorded_connector_ids|normal_inference_endpoint|DGX_private_IP|Kibana_build_hash|space|space_id|user_id|usage_log_ids|ki_id|KI_id|report_id|attachment_id|proposal_id|attack_discovery_id|ai_index_id|endpoint_id|endpoint_ids)$',re.I)
URL_KEYS = {'url','source_url','workflow_url','investigation_url','original_url','execution_links','workflow_executions','investigation_conversation_ids','related_shared_parent_Investigation_ids','missing_cached_execution_ids','execution_ids'}
OMISSION = 'Private deployment evidence omitted from this public edition.'

def empty(v):
 return [] if isinstance(v,list) else {} if isinstance(v,dict) else ''

def scrub_text(s):
 s,n=PRIVATE_DOMAIN.subn('',s);AUDIT['private_urls_removed']+=n
 s,n=LOCAL_PATH.subn('[private-source-path]',s);AUDIT['local_paths_removed']+=n
 s,n=re.subn(r'\b(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b','[private-host]',s);AUDIT['private_host_addresses_removed']+=n
 s,n=re.subn(r'\baz-[A-Za-z0-9]+-[A-Za-z0-9._-]+','[private-deployment]',s);AUDIT['deployment_names_removed']+=n
 s,n=re.subn(r'\bnim-alertzero-(?:load-coverage|native|frontier|coverage)[A-Za-z0-9._-]*','evaluation-space',s);AUDIT['test_space_names_replaced']+=n
 s,n=UUID.subn(lambda m:'public-'+hashlib.sha256(m.group().lower().encode()).hexdigest()[:16],s);AUDIT['identifiers_pseudonymized']+=n
 s=s.replace('https://llmevals.secpms.co/nvidia/','https://nvidia-az.secpms.co/')
 return s

def sanitize(v,key=''):
 if IDENTITY_KEY.fullmatch(key) or key in URL_KEYS:
  AUDIT['identity_fields_removed']+=1;return empty(v)
 if key in {'captured_screenshots','trace_exports'}:
  AUDIT['private_evidence_collections_removed']+=1;return []
 if isinstance(v,dict):return {k:sanitize(x,k) for k,x in v.items()}
 if isinstance(v,list):return [sanitize(x,key) for x in v]
 if isinstance(v,str):
  if v.startswith('data:'):
   # Only source-authored generic plot assets survive; embedded archives and
   # private UI screenshots are regenerated or omitted in this public edition.
   if v.startswith(('data:application/zip','data:image/jpeg')):
    AUDIT['private_embedded_payloads_removed']+=1;return ''
   if v.startswith('data:text/csv;base64,'):
    try:
     raw=base64.b64decode(v.split(',',1)[1]).decode();return 'data:text/csv;base64,'+base64.b64encode(scrub_text(raw).encode()).decode()
    except Exception:return ''
   return v
  return scrub_text(v)
 return v

def sanitize_html(path):
 doc=html.document_fromstring(path.read_text())
 for el in doc.xpath('//script[@type="application/json"]'):
  try:el.text=json.dumps(sanitize(json.loads(el.text or '{}')),ensure_ascii=False,separators=(',',':'))
  except json.JSONDecodeError:pass
 for el in list(doc.xpath('//img[starts-with(@src,"data:image/jpeg")]')):
  el.drop_tree();AUDIT['private_embedded_screenshots_removed']+=1
 for el in doc.xpath('//*[@href or @src]'):
  for attr in ('href','src'):
   v=el.get(attr,'')
   if v.startswith('data:application/zip'):
    el.set(attr,'/nvidia/alertzero-customer-setup.zip');AUDIT['private_embedded_archives_removed']+=1
   elif PRIVATE_DOMAIN.search(v):
    el.attrib.pop(attr,None);AUDIT['private_html_links_removed']+=1
 # Keep the section anchor so old URLs and the navigation stay useful.
 for el in doc.xpath('//*[@id="ui-evidence"]'):
  for child in list(el):el.remove(child)
  el.text=None
  el.append(html.fragment_fromstring('<div class="ui-evidence-index"><h2>In-product evidence</h2><p>Private deployment screenshots, conversation links and raw trace exports are omitted from this public edition. The scenario summaries, authored synthetic golden facts, aggregate token counts and measured timings remain available below and in the data downloads.</p></div>'))
 out=html.tostring(doc,encoding='unicode',doctype='<!doctype html>')
 path.write_text(scrub_text(out)+'\n')

parser=argparse.ArgumentParser();parser.add_argument('--report',action='store_true');args=parser.parse_args()
if args.report:
 sanitize_html(REPORT/'report.html')
 # The former offline entry must never retain a separate private package.
 (REPORT/'alertzero-customer-brief.html').write_text((REPORT/'report.html').read_text())
else:
 for dirname in ('screenshots','trace-exports'):
  p=REPORT/dirname
  if p.exists():
   AUDIT['private_binary_files_removed']+=sum(x.is_file() for x in p.rglob('*'));shutil.rmtree(p)
 for name in ('alertzero-customer-brief.pdf','alertzero-customer-brief-html.zip','alertzero-customer-setup.zip','PUBLICATION-MANIFEST.json','FILE-MANIFEST.json','figures/agent-traces-side-by-side.jpg'):
  p=REPORT/name
  if p.exists():p.unlink();AUDIT['superseded_artifacts_removed']+=1
 for name in ('B200-sizing-5-to-100-users.csv','recommendation-calculator-policy.json'):
  p=REPORT/'data'/name
  if p.exists():p.unlink();AUDIT['deprecated_user_sizing_artifacts_removed']+=1
 for p in REPORT.rglob('*'):
  if not p.is_file() or p.suffix.lower() not in {'.json','.csv','.md','.yaml','.yml','.env','.example','.py','.sh','.svg'}:continue
  if p.name=='README.md':continue
  if p.suffix.lower()=='.json':
   try:result=json.dumps(sanitize(json.loads(p.read_text())),indent=2,ensure_ascii=False)+'\n'
   except json.JSONDecodeError:result=scrub_text(p.read_text())
  elif p.suffix.lower()=='.csv':
   rows=list(csv.DictReader(io.StringIO(p.read_text())))
   if rows:
    buf=io.StringIO();w=csv.DictWriter(buf,fieldnames=list(rows[0]));w.writeheader();w.writerows({k:sanitize(v,k) for k,v in row.items()} for row in rows);result=buf.getvalue()
   else:result=p.read_text()
  else:result=scrub_text(p.read_text())
  p.write_text(result);AUDIT['text_files_processed']+=1
 # Remove stale screenshot counts and links even from the empty provenance stub.
 (REPORT/'data/in-product-screenshots.json').write_text(json.dumps({'schema':'public-evidence-omission/v1','capture_count':0,'captured_screenshots':[],'trace_exports':[],'scope':OMISSION},indent=2)+'\n')
 print(json.dumps(dict(AUDIT),indent=2))
(ROOT/'PUBLIC-SANITIZATION-AUDIT.json').write_text(json.dumps({'edition':'sanitized public','phase':'report' if args.report else 'assets','counts':dict(AUDIT),'omitted':['Private screenshots and their embedded JPEG copies','Raw agent trace exports','Private conversation/workflow URLs and deployment identities','Historical user-count/GPU-scaling projections','Prior private PDF/ZIP artifacts; public replacements generated separately']},indent=2)+'\n')
if args.report:print(json.dumps(dict(AUDIT),indent=2))
