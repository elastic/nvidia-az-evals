# Customer NIM starter files — eight B200 GPUs

This directory contains an extracted configuration and deployment starter files. It accompanies the customer setup appendix. The original running configuration was restored and passed both replica-generation and Elasticsearch inference checks. This portable Compose manifest has been syntax checked offline; it has **not** been installed on a clean customer host. Complete every acceptance gate below before using production data.

## Scope and hardware gate

The reference is one Linux DGX B200 server, **8 NVIDIA B200 GPUs**, two Ultra replicas with four GPUs each. The host exposed 183,359 MiB per GPU. A compatible non-DGX Linux server can use the same topology only after NVIDIA confirms model, image, driver and interconnect support. Eight GPU devices of an arbitrary model do not establish equivalent memory, NVFP4 kernel support, bandwidth or measured capacity. On different hardware select a vendor-supported topology, then rerun quality and mixed-load tests.

The exact benchmark image is `nvcr.io/nim/nvidia/model-free-nim:3.0.0`, pinned by digest in Compose. Public documentation currently describes other image versions. Verify entitlement/access and support for this exact digest with NVIDIA; do not replace it with `latest` while claiming equivalent results. The observed driver `580.178.04`, Docker `29.2.1`, bundled vLLM `0.26.0` and Dynamo `1.4.0.dev20260730` are reference versions, not generic minimum requirements.

`SOURCE-MANIFEST.json` records extraction provenance. The historical Ultra download did not retain a full Git revision or weight-file manifest. Therefore model ID alone cannot prove identical historical weight bytes. Pin a full customer model commit and retain its checksums for future reproductions.

## 1. Prepare a new host

Install the Linux distribution's supported NVIDIA driver and the NVIDIA-recommended Fabric Manager/NVSwitch stack for the server. Follow the server vendor's procedure. Verify topology and a clean GPU state:

```bash
nvidia-smi
nvidia-smi --query-gpu=index,name,memory.total,driver_version --format=csv
nvidia-smi topo -m
free -h
df -h /srv
```

Install Docker Engine and Compose plugin using the [official distribution instructions](https://docs.docker.com/engine/install/). Install [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html). The following runtime configuration step changes the Docker daemon and restarts Docker; run it during provisioning, before other containers serve traffic:

```bash
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker
sudo docker run --rm --runtime=nvidia --gpus all ubuntu nvidia-smi
sudo docker compose version
```

The GPU check should list eight B200 devices inside a container. Check available RAM and persistent NVMe space against the actual selected checkpoint download size and NVIDIA's support guidance. Two workers each reserve 64 GiB shared-memory limits; these limits are not an instruction to preallocate 128 GiB of RAM. Do not run other GPU workloads on these devices while qualifying this configuration.

## 2. Stage and pin model files

Unpack this directory to a new customer-owned deployment directory. Create a **new** persistent model root, for example `/srv/alertzero-nim/models`, with sufficient NVMe space and read/traverse permissions for the image's `nim` user. Do not overwrite an existing model installation. Install the Hugging Face client in an isolated Python environment:

```bash
python3 -m venv .download-venv
.download-venv/bin/pip install huggingface_hub
export NIM_MODEL_ROOT=/srv/alertzero-nim/models
export NIM_MODEL_REPO=nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4
export NIM_MODEL_REVISION=REPLACE_WITH_APPROVED_40_CHARACTER_MODEL_COMMIT
```

Select and record a full commit from NVIDIA's official model repository. Review and accept applicable model terms. Authenticate interactively with `.download-venv/bin/hf auth login` only if required. Never put a token in the command line, report or shared `.env`.

```bash
.download-venv/bin/hf download "$NIM_MODEL_REPO" \
  --revision "$NIM_MODEL_REVISION" --dry-run
.download-venv/bin/hf download "$NIM_MODEL_REPO" \
  --revision "$NIM_MODEL_REVISION" \
  --local-dir "$NIM_MODEL_ROOT/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4"
.download-venv/bin/hf cache verify "$NIM_MODEL_REPO" \
  --revision "$NIM_MODEL_REVISION" \
  --local-dir "$NIM_MODEL_ROOT/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4" \
  --fail-on-missing-files
python3 fingerprint_model.py \
  --model-dir "$NIM_MODEL_ROOT/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4" \
  --revision "$NIM_MODEL_REVISION" --output customer-model-files.json
```

Keep `customer-model-files.json` with your deployment records. Fingerprinting reads all model files and may take time; it does not modify weights. Files are mounted read-only into the service. Model cache persistence is separate from these persistent checkpoint files; the extracted baseline did not bind a persistent `/opt/nim/.cache` directory. Adding a cache volume is an operational change that should be revalidated.

## 3. Create customer secrets and pull pinned images

Create root-owned mode-0600 `/etc/nim-operations/ngc.env` containing your customer NGC API key. Run `sudo python3 operations/create_customer_secrets.py ngc` on the customer host; it prompts without echo and refuses to replace an existing file. If NVIDIA confirms this pinned image is keyless, keep an empty value in this private file. All three NIM services reference it. Use a password manager or interactive editor; do not put the real value in shell history or this directory.

If registry authentication is required, run `sudo docker login nvcr.io --username '$oauthtoken'` and paste your NGC personal key at the password prompt. Docker credentials must be protected by your credential store. Pull exactly the image digests in Compose:

```bash
sudo docker pull nvcr.io/nim/nvidia/model-free-nim@sha256:519c90a2460665bf6e9519340754e36a01a135708d61eefcff1e71eb4fcdc7a5
sudo docker pull quay.io/coreos/etcd@sha256:758d909e35dc0fd7327ddbacb30f12291a7dad7ca097f3d647700b482ce0d23e
cp .env.example .env
```

Edit `.env` to set the absolute model root; it contains no secrets. Ensure both the checkpoint folder and all required files exist and are readable. Preflight port 8000, port 18080, network `nemotron-dynamo-net` and the container names `nim3-etcd`, `nim3-frontend`, `nim3-worker-0`, `nim3-worker-1`: if any belong to an existing deployment, **stop and choose a separate host or an intentionally adapted namespace/monitor configuration**. Do not delete or replace them.

## 4. Launch the serving topology

```bash
sudo docker compose config --quiet
sudo docker compose up -d etcd frontend worker0 worker1
sudo docker compose ps
sudo docker compose logs --tail=100 frontend worker0 worker1
curl --fail http://127.0.0.1:8000/v1/health/live
curl --fail http://127.0.0.1:8000/v1/health/ready
curl --fail http://127.0.0.1:8000/v1/models
```

Initial loading and compilation may take time. Wait for readiness; do not treat a running container as a generated-response success. The models response must advertise `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4`. Check that worker0 sees only GPUs 0–3 and worker1 only 4–7.

The worker entrypoint **and** command both name `/opt/nim/start_server.sh` because that is the captured launch contract of this pinned image. Do not apply this unusual invocation to other images. If startup rejects it, stop qualification and reconcile the image's supported launch instructions with NVIDIA; the portable manifest is not a clean-host-certified installer.

### Retained serving settings

Both workers retain TP4, expert parallelism, 24 sequences, 32,768 batched tokens, 90% executor memory target, prefix caching, aligned Mamba state and the hybrid cache manager. Dynamo uses etcd discovery, ZMQ events and KV-aware routing. The parsers are `qwen3_coder` for tools and `nemotron3` for reasoning. All explicit baseline environment values are in `env/`. No MTP speculation, reduced-reasoning override, cache-precision experiment or candidate sampler is enabled.

The API limit is configured as 1,048,576 tokens. The observed local checkpoint config declared 262,144; the baseline explicitly allowed a larger context. This guide preserves that setting for reproduction, not a demonstrated 1M-token AlertZero quality or concurrency promise. A changed checkpoint config or backend requires renewed validation. The model's official current card separately advertises up to 1M tokens.

## 5. Install the authenticated streaming gateway

`operations/nim_production_gzip_gateway.py` is the exact final verified source, SHA256 `b65c675bf348b5fdfe2d5ce06e0ccb5b7aea54ef4ac4581b972077d7ebd45399`. It is standard-library Python. Run `sudo python3 operations/create_customer_secrets.py gateway` on the customer host to generate a new bearer credential in root-owned mode0600 `/etc/nim-operations/gateway.env` without printing it. It also creates a root-only gateway-curl.conf so curl does not expose the header in process arguments. Transfer it securely to Elastic's inference endpoint secret settings. Never reuse benchmark credentials.

```bash
sudo install -d -m 0755 /opt/nim-operations
sudo install -d -m 0700 /etc/nim-operations
sudo install -m 0644 operations/nim_production_gzip_gateway.py /opt/nim-operations/
sudo install -m 0644 systemd/nim-profile-gateway.service /etc/systemd/system/
# Create /etc/nim-operations/gateway.env securely from its example before starting.
sudo systemctl daemon-reload
sudo systemctl enable --now nim-profile-gateway.service
sudo systemctl status nim-profile-gateway.service
```

The public path is `/v1/chat/completions`, which preserves request bytes and full model reasoning. Do not point AlertZero at `/fast/v1/` or `/medium/v1/`. The gateway listens only on 127.0.0.1:18080 and forwards only to 127.0.0.1:8000. Missing/wrong bearer credentials must return 401. The 64-connection admission limit is not a customer capacity guarantee. Negotiated gzip preserves decoded SSE bytes; transfer reduction does not establish model speedup. A reverse proxy must preserve streaming, allow sufficiently long idle/read deadlines for real investigations, and avoid response buffering.

The source is a purpose-built reference gateway, not a managed enterprise API gateway. Review it and apply customer patching, auth/secret-rotation and logging policy before production. Its scalar logs omit request/response bodies and credentials.

## 6. Reach Elastic securely

For production, use the customer's stable authenticated TLS ingress or approved private connectivity from the Elasticsearch inference nodes. DNS and certificate trust must work from Elasticsearch, not just Kibana or an administrator laptop. Expose the gateway, never etcd, worker metrics or the raw unauthenticated frontend.

To reproduce the development transport, use a **customer-owned** ngrok account and assigned static domain. Install the ngrok agent from its official distribution. Adapt `systemd/nim-ngrok.service.example` to the customer's executable path, dedicated account, domain and mode0600 agent config. Use `/var/lib/nim-ngrok/ngrok.yml`, with a mode0700 parent directory and mode0600 file owned by the dedicated tunnel account. The gateway/NGC files remain in root-only `/etc/nim-operations`; do not place this nonroot tunnel config there. The template is intentionally not installable until these placeholders are replaced. Disable request inspection (`--inspect=false`). Apply the customer's policy for third-party transport of security data. For a new dedicated install, the following prepares a local account and its protected directory. If the account or directory already belongs to another installation, stop and select a new namespace instead of replacing it.

```bash
sudo useradd --system --home-dir /var/lib/nim-ngrok --shell /usr/sbin/nologin nim-tunnel
sudo install -d -m 0700 -o nim-tunnel -g nim-tunnel /var/lib/nim-ngrok
sudo install -m 0600 -o nim-tunnel -g nim-tunnel operations/ngrok.yml.example /var/lib/nim-ngrok/ngrok.yml
sudoedit /var/lib/nim-ngrok/ngrok.yml
sudo -u nim-tunnel /usr/local/bin/ngrok config check --config=/var/lib/nim-ngrok/ngrok.yml
sudo install -m 0644 systemd/nim-ngrok.service.example /etc/systemd/system/nim-ngrok.service
sudoedit /etc/systemd/system/nim-ngrok.service
# Set User=nim-tunnel, the actual binary path, and the customer's assigned domain first.
sudo systemctl daemon-reload
sudo systemctl enable --now nim-ngrok.service
sudo systemctl status nim-ngrok.service --no-pager
```

Verify a full streamed response after restarting only the tunnel service and after ending the SSH session.

## 7. Verify full responses before Elastic setup

The gateway secret helper creates `/etc/nim-operations/gateway-curl.conf` containing the bearer header, mode0600. Use that protected file. Then run an authenticated streamed generation through the public TLS URL:

```bash
sudo curl --config /etc/nim-operations/gateway-curl.conf \
  --fail --compressed --no-buffer --max-time 180 \
  https://YOUR_CUSTOMER_NIM_DOMAIN/v1/chat/completions \
  -H 'Content-Type: application/json' \
  --data '{"model":"nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4","messages":[{"role":"user","content":"Reply with READY."}],"max_tokens":256,"stream":true}'
```

Require a completed SSE stream and final visible answer. Also run the report's tool-call and structured-output checks through Elastic; a plain chat completion alone is insufficient for all AlertZero workers. Keep full reasoning by default. Global thinking-off mode was faster in the earlier limited verdict study but changed two of 18 expected verdicts.

## 8. Install replica health monitoring

Install `operations/nim_generation_monitor.py`, its example JSON as `/etc/nim-operations/monitor.json`, and `systemd/nim-generation-monitor.*`. Its container/network names match this Compose file. The monitor maps current worker IDs and requires each pinned response attribution to match; it does not claim replica health from readiness alone.

```bash
sudo install -m 0644 operations/nim_generation_monitor.py /opt/nim-operations/
sudo install -m 0600 operations/monitor.example.json /etc/nim-operations/monitor.json
sudo install -m 0644 systemd/nim-generation-monitor.service systemd/nim-generation-monitor.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now nim-generation-monitor.timer
sudo python3 /opt/nim-operations/nim_generation_monitor.py --config /etc/nim-operations/monitor.json
sudo cat /var/lib/nim-generation-monitor/latest.json
```

Set the generation deadline above observed loaded latency if 15 seconds is too short. The monitor never resets/reboots/removes workers. Add external alerting on both failure and stale timestamps. Optional end-to-end Elastic canary files are provided; create a customer API key with only `monitor_inference`, no index access, and expiry/rotation. Supply a root-only `elastic-canary.json` from `operations/elastic-canary.example.json`; never copy benchmark credentials. The template checks about every 5 minutes. The hardened unit requires its writable state directory to exist before startup:

```bash
sudo install -m 0644 operations/elastic_inference_canary.py /opt/nim-operations/
sudo install -d -m 0700 /var/lib/nim-operations
sudo install -m 0600 operations/elastic-canary.example.json /etc/nim-operations/elastic-canary.json
sudoedit /etc/nim-operations/elastic-canary.json
# Set the real Elasticsearch URL and the new key's encoded value; no admin password.
sudo install -m 0644 systemd/nim-elastic-canary.service systemd/nim-elastic-canary.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo python3 /opt/nim-operations/elastic_inference_canary.py --config /etc/nim-operations/elastic-canary.json
sudo systemctl enable --now nim-elastic-canary.timer
sudo cat /var/lib/nim-operations/elastic-status.json
```

Recheck both replica generations after a daemon reload on hosts affected by the NVIDIA Container Toolkit systemd-cgroup issue.

For GPU telemetry:

```bash
nvidia-smi --query-gpu=timestamp,index,name,utilization.gpu,memory.used,memory.total,power.draw --format=csv -l 2
```

GPU utilization is sampled activity, not Tensor Core occupancy or a direct users-to-GPU conversion. GPU memory allocated near90% does not mean90% compute utilization.

## 9. Customer acceptance and operations

After creating and assigning the Elastic endpoint, require: both replica generations; authenticated public streamed response; Elastic inference stream; native tool call; structured result; all 6 AlertZero workers against a separately owned golden fixture space; no frontier/provider fallback; no pending autonomous actions from test runs; and a loaded mixed-worker p50/p95/throughput/GPU measurement matching the customer's target arrival pattern. Use the report's 69-case ledger as a readable test plan, not 69 independent model trials or a production accuracy certificate.

Record model/image digests, OS/driver/Fabric Manager, GPU memory/topology, Elastic build, feature flags, role bindings, request defaults, workload and measurement window. Begin in a supervised pilot. Scale with the conditional calculator, then measure on the deployed host. Do not sell a universal percentage guarantee from GPU count.

To stop only this newly installed Compose project during an approved maintenance window, use `sudo docker compose stop`; this retains containers and model files. Do not use volume deletion, GPU reset or reboot as an automated troubleshooting step. Do not issue `docker compose down` against a namespace that was not created by this install.

## Official references

- [NVIDIA Container Toolkit installation](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)
- [NVIDIA NIM installation and image selection](https://docs.nvidia.com/nim/large-language-models/latest/get-started/installation.html)
- [NVIDIA model-free NIM](https://docs.nvidia.com/nim/large-language-models/2.0.13/deployment/model-free-nim.html)
- [NVIDIA's Ultra model card and terms](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4)
- [Hugging Face CLI revision download and verification](https://huggingface.co/docs/huggingface_hub/en/package_reference/cli)
- [ngrok agent configuration](https://ngrok.com/docs/gateway/agent/config)
- [Docker Engine installation](https://docs.docker.com/engine/install/)

Consult the customer report appendix for the Elastic Security and AlertZero setup, endpoint API body, model routing, worker bindings and complete acceptance gates.
