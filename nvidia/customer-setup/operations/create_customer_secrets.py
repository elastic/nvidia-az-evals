#!/usr/bin/env python3
"""Create new root-only customer files without printing secrets or replacing any file."""
import argparse,getpass,os,re,secrets,stat
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('kind',choices=['ngc','gateway'])
a=p.parse_args()
if os.geteuid()!=0:p.error('run with sudo on the customer host')
parent=Path('/etc/nim-operations')
if parent.exists():
    st=parent.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=0 or st.st_mode & 0o077:p.error('/etc/nim-operations must be a root-owned mode0700 directory')
else:parent.mkdir(mode=0o700)
target=parent/('ngc.env' if a.kind=='ngc' else 'gateway.env')
if target.exists() or target.is_symlink():p.error(target.name+' already exists; no files replaced')
if a.kind=='ngc':
    token=getpass.getpass('Customer NGC personal key (blank only if exact image supports keyless access): ')
    if not re.fullmatch(r'[-._A-Za-z0-9]*',token):p.error('unsupported NGC key characters; use the issued key with letters, digits, hyphens, underscores or periods')
    value='NGC_API_KEY='+token+'\n'; target=parent/'ngc.env'
else:
    token=secrets.token_urlsafe(48)
    value='NIM_GATEWAY_TOKEN='+token+'\nNIM_GATEWAY_MAX_INFLIGHT=64\nNIM_GATEWAY_GZIP_ENABLED=1\n';target=parent/'gateway.env'
    curl_target=parent/'gateway-curl.conf'
    if curl_target.exists() or curl_target.is_symlink():p.error('gateway-curl.conf already exists; no files replaced')
fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
try:
    with os.fdopen(fd,'w') as out:out.write(value)
except Exception:
    raise
print('Created '+str(target)+' with mode0600; secret values were not printed.')
if a.kind=='gateway':
    fd=os.open(curl_target,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
    with os.fdopen(fd,'w') as out:out.write('header = "Authorization: Bearer '+token+'"\n')
    print('Created '+str(curl_target)+' with mode0600; secret values were not printed.')
