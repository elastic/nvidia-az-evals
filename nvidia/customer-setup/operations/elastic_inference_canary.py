#!/usr/bin/env python3
"""One bounded inference through Elasticsearch. Credentials stay in root-only config."""
import argparse
import datetime
import json
import os
import pathlib
import time
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', default='/etc/nim-operations/elastic-canary.json')
    args = parser.parse_args()
    cfg = json.loads(pathlib.Path(args.config).read_text())
    started = time.monotonic()
    result = {'checked_at_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'endpoint': cfg['inference_id'], 'healthy': False}
    try:
        request = urllib.request.Request(
            cfg['elasticsearch_url'].rstrip('/') + '/_inference/chat_completion/' + cfg['inference_id'],
            data=json.dumps({'messages': [{'role': 'user', 'content': 'Reply exactly READY'}],
                             'max_completion_tokens': 128}).encode(),
            headers={'Content-Type': 'application/json',
                     'Authorization': 'ApiKey ' + cfg['api_key']}, method='POST')
        with urllib.request.urlopen(request, timeout=cfg.get('timeout_s', 30)) as response:
            data = json.load(response)
            content = data.get('choices', [{}])[0].get('message', {}).get('content', '')
            result.update(http_status=response.status,
                          healthy=response.status == 200 and content.strip() == 'READY')
            if not result['healthy']:
                result['failure'] = 'unexpected_response'
    except urllib.error.HTTPError as error:
        result.update(http_status=error.code, failure='http_error')
    except Exception as error:
        result['failure'] = type(error).__name__
    result['elapsed_s'] = round(time.monotonic() - started, 3)
    destination = pathlib.Path(cfg.get('status_file', '/var/lib/nim-operations/elastic-status.json'))
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp = destination.with_suffix('.tmp')
    temp.write_text(json.dumps(result, indent=2) + '\n')
    os.replace(temp, destination)
    prom = destination.with_suffix('.prom')
    prom.write_text('# TYPE nim_elastic_inference_healthy gauge\n'
                    + 'nim_elastic_inference_healthy ' + str(int(result['healthy'])) + '\n'
                    + '# TYPE nim_elastic_inference_last_check_timestamp_seconds gauge\n'
                    + 'nim_elastic_inference_last_check_timestamp_seconds ' + str(time.time()) + '\n'
                    + '# TYPE nim_elastic_inference_check_duration_seconds gauge\n'
                    + 'nim_elastic_inference_check_duration_seconds ' + str(result['elapsed_s']) + '\n')
    print(json.dumps(result), flush=True)
    return 0 if result['healthy'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
