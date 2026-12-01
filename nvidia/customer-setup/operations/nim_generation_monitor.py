#!/usr/bin/env python3
"""Read-only NIM generation canary; Python 3.10+, no third-party packages.

One invocation performs one cycle. No container/engine restart or GPU operation
exists in this program. Request/response bodies and credentials are never logged.
See README.md for routing attribution, exit codes and benchmark suppression.
"""
from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import json
import math
import multiprocessing as mp
from multiprocessing.connection import wait
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


METRICS = (
    "vllm:request_success_total", "vllm:generation_tokens_total",
    "vllm:num_requests_running", "vllm:num_requests_waiting",
    "vllm:num_preemptions_total",
)


def utc() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    with tmp.open("w", encoding="utf-8") as handle:
        os.chmod(tmp, 0o600)
        json.dump(value, handle, separators=(",", ":"), allow_nan=False)
        handle.write("\n")
    os.replace(tmp, path)


def write_prometheus(path: Path, result: dict) -> None:
    def label(value: str) -> str:
        return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    lines = [
        "# TYPE nim_monitor_cycle_timestamp_seconds gauge",
        f"nim_monitor_cycle_timestamp_seconds {time.time():.3f}",
        "# TYPE nim_monitor_frontend_ready gauge",
        f"nim_monitor_frontend_ready {int(result.get('frontend_ready', False))}",
        "# TYPE nim_monitor_generation_check_failed gauge",
        f"nim_monitor_generation_check_failed {int(result.get('status') == 'check_failed')}",
    ]
    for name, report in result.get("workers", {}).items():
        labels = '{worker="' + label(name) + '"}'
        ready = 1 if report.get("readiness") == "ready" else 0 if report.get("readiness") == "failed" else -1
        observed = report.get("generation") in ("verified_canary", "observed_activity")
        lines.extend([
            f"nim_monitor_worker_ready{labels} {ready}",
            f"nim_monitor_worker_generation_observed{labels} {int(observed)}",
            f"nim_monitor_worker_canary_verified{labels} {int(report.get('generation') == 'verified_canary')}",
            f"nim_monitor_worker_activity_stale_suspected{labels} {int(report.get('activity_stale_suspected', False))}",
        ])
        if report.get("last_generation_activity_at") is not None:
            lines.append(f"nim_monitor_worker_last_generation_activity_seconds{labels} {report['last_generation_activity_at']:.3f}")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    tmp.write_text("\n".join(lines) + "\n")
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def http_child(connection, spec: dict) -> None:
    """The parent enforces a wall-clock deadline, including DNS and trickle I/O."""
    start = time.monotonic()
    result = {"ok": False}
    try:
        body = json.dumps(spec["body"]).encode() if "body" in spec else None
        request = urllib.request.Request(
            spec["url"], data=body, headers=spec.get("headers", {}),
            method="POST" if body is not None else "GET",
        )
        # Host-local checks must not accidentally transit an environment proxy.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(request, timeout=spec["timeout"]) as response:
            result["http_status"] = response.status
            raw = response.read(spec.get("limit", 2_000_000) + 1)
            if len(raw) > spec.get("limit", 2_000_000):
                result["error"] = "response_too_large"
            elif spec.get("kind") == "metrics":
                result.update(ok=True, text=raw.decode("utf-8", errors="replace"))
            elif spec.get("kind") == "generation":
                data = json.loads(raw)
                choices = data.get("choices")
                choice = choices[0] if isinstance(choices, list) and choices else {}
                message = choice.get("message", {})
                content = message.get("content")
                valid = isinstance(content, str) and bool(content.strip())
                # Deliberately do not return model text, prompt, tool arguments,
                # response IDs, HTTP headers, or remote error bodies to the parent.
                result["ok"] = valid and not data.get("error")
                if not result["ok"]:
                    result["error"] = "missing_generated_content"
                attribution = data.get("nvext", {}).get("worker_id", {})
                if isinstance(attribution, dict):
                    worker_id = attribution.get("decode_worker_id")
                    if isinstance(worker_id, int) and not isinstance(worker_id, bool):
                        result["worker_id"] = str(worker_id)
                usage = data.get("usage", {})
                count = usage.get("completion_tokens")
                result["completion_tokens"] = count if isinstance(count, int) and not isinstance(count, bool) and 0 <= count <= 1_000_000 else None
                reason = choice.get("finish_reason")
                result["finish_reason"] = reason if reason in ("stop", "length", "tool_calls", "content_filter", "function_call") else None
            elif spec.get("kind") == "discovery":
                data = json.loads(raw)
                instances = data.get("instances", [])
                result["instances"] = []
                for instance in instances:
                    if instance.get("component") != "backend" or instance.get("endpoint") != "generate":
                        continue
                    worker_id = instance.get("instance_id")
                    transport = instance.get("transport", {}).get("tcp")
                    if not isinstance(worker_id, int) or isinstance(worker_id, bool) or not isinstance(transport, str):
                        continue
                    host = urllib.parse.urlsplit("tcp://" + transport).hostname
                    if host and 0 <= worker_id < 2**64:
                        result["instances"].append({"host": host, "instance_id": str(worker_id)})
                result["ok"] = isinstance(instances, list)
            else:
                result["ok"] = 200 <= response.status < 300
    except urllib.error.HTTPError as exc:
        result.update(http_status=exc.code, error="http_error")
    except (TimeoutError, OSError, urllib.error.URLError):
        result["error"] = "connection_error"
    except (ValueError, TypeError, AttributeError, KeyError):
        result["error"] = "invalid_response"
    except Exception:
        result["error"] = "request_error"
    result["elapsed_s"] = round(time.monotonic() - start, 3)
    try:
        connection.send(result)
    finally:
        connection.close()


def fetch_many(specs: dict[str, dict]) -> dict[str, dict]:
    """Bound every HTTP call in a disposable process; at most 16 configured calls."""
    context = mp.get_context("spawn")
    pending, results = {}, {}
    try:
        for key, spec in specs.items():
            reader, writer = context.Pipe(duplex=False)
            process = context.Process(target=http_child, args=(writer, spec))
            process.start()
            writer.close()
            pending[reader] = (key, process, time.monotonic() + spec["timeout"])
        while pending:
            now = time.monotonic()
            nearest = min(value[2] for value in pending.values())
            ready = wait(list(pending), timeout=max(0.0, nearest - now))
            for reader in ready:
                key, process, _ = pending.pop(reader)
                try:
                    results[key] = reader.recv()
                except EOFError:
                    results[key] = {"ok": False, "error": "request_process_failed"}
                reader.close()
                process.join(timeout=0.1)
                if process.is_alive():
                    process.terminate()
                process.join(timeout=0.5)
            now = time.monotonic()
            for reader, (key, process, deadline) in list(pending.items()):
                if now >= deadline:
                    results[key] = {"ok": False, "error": "deadline_exceeded"}
                    process.terminate()
                    process.join(timeout=0.5)
                    reader.close()
                    del pending[reader]
    finally:
        for reader, (_, process, _) in pending.items():
            process.terminate()
            process.join(timeout=0.5)
            reader.close()
    return results


def metric_samples(text: str) -> list[tuple[str, dict[str, str], float]]:
    samples = []
    for line in text.splitlines():
        match = re.match(r'^([^\s{]+)(\{.*\})?\s+([^\s]+)(?:\s+\d+)?$', line)
        if not match or line.startswith("#"):
            continue
        try:
            value = float(match[3])
        except ValueError:
            continue
        if not math.isfinite(value):
            continue
        labels = {}
        for key, encoded in re.findall(r'(\w+)="((?:[^"\\]|\\.)*)"', match[2] or ""):
            try:
                labels[key] = json.loads('"' + encoded + '"')
            except ValueError:
                pass
        samples.append((match[1], labels, value))
    return samples


def metric_totals(samples) -> dict:
    return {
        name: sum(value for metric, _, value in samples if metric == name)
        for name in METRICS if any(metric == name for metric, _, _ in samples)
    }


def worker_endpoint(worker: dict, docker_timeout: float) -> tuple[str | None, str | None, str | None]:
    """Only docker inspect is used. Resolve changed container IPs every cycle."""
    if worker.get("container"):
        try:
            raw = subprocess.run(
                ["docker", "inspect", worker["container"]], capture_output=True,
                timeout=docker_timeout, check=True, text=True,
            )
            info = json.loads(raw.stdout)[0]
            if not info.get("State", {}).get("Running"):
                return None, None, "container_not_running"
            networks = info.get("NetworkSettings", {}).get("Networks", {})
            network = worker.get("network")
            addresses = ([networks.get(network, {}).get("IPAddress")] if network
                         else [data.get("IPAddress") for data in networks.values()])
            addresses = [address for address in addresses if address]
            if len(addresses) != 1:
                return None, None, "container_address_ambiguous"
            return addresses[0], info["State"].get("StartedAt"), None
        except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
            return None, None, "container_inspect_failed"
    return worker.get("host"), worker.get("identity", worker.get("host")), None


def endpoint(host: str, port: int, path: str) -> str:
    host = f"[{host}]" if ":" in host and not host.startswith("[") else host
    return f"http://{host}:{port}{path}"


def configured_instance_id(worker: dict, samples) -> str | None:
    source = worker.get("instance_id_metric")
    if source:
        candidates = {
            labels.get(source["label"]) for name, labels, _ in samples
            if name == source["name"] and labels.get(source["label"])
        }
        if len(candidates) == 1:
            candidate = next(iter(candidates))
            if candidate.isdecimal() and int(candidate) < 2**64:
                return str(int(candidate))
        return None
    candidate = worker.get("instance_id")
    if candidate is not None and str(candidate).isdecimal() and int(candidate) < 2**64:
        return str(int(candidate))
    return None


def validate(config: dict) -> None:
    workers = config.get("workers", [])
    if not 1 <= len(workers) <= 6:
        raise ValueError("Configure one through six workers")
    names = [worker["name"] for worker in workers]
    if len(set(names)) != len(names):
        raise ValueError("Worker names must be unique")
    parsed = urllib.parse.urlsplit(config["frontend_url"])
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("frontend_url must be HTTP(S) without embedded credentials")
    if not isinstance(config["model"], str) or not config["model"]:
        raise ValueError("model is required")
    for key, low, high, default in [
        ("http_timeout_seconds", 1, 10, 3),
        ("generation_timeout_seconds", 1, 40, 15),
        ("minimum_generation_interval_seconds", 60, 86400, 60),
        ("activity_stale_seconds", 60, 86400, 300),
    ]:
        value = config.setdefault(key, default)
        if not isinstance(value, (int, float)) or not low <= value <= high:
            raise ValueError(f"Invalid {key}")
    for worker in workers:
        if not worker.get("container") and not worker.get("host"):
            raise ValueError("Every worker needs container or host")
        for key in ("metrics_port", "ready_port"):
            value = worker.setdefault(key, 9090)
            if not isinstance(value, int) or not 1 <= value <= 65535:
                raise ValueError("Invalid worker port")


def run_cycle(config: dict, state: dict, readiness_only: bool) -> tuple[dict, dict, int]:
    now = time.time()
    result = {"timestamp": utc(), "workers": {}, "canaries": [], "actions": []}
    timeout = config["http_timeout_seconds"]
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    token_name = config.get("api_key_environment")
    if token_name:
        token = os.environ.get(token_name)
        if not token:
            result.update(status="unknown", error="api_key_environment_missing")
            return result, state, 2
        headers["Authorization"] = "Bearer " + token
    initial = {
        "frontend": {"url": config["frontend_url"].rstrip("/") + "/v1/health/ready", "timeout": timeout, "headers": headers},
        "discovery": {"url": config["frontend_url"].rstrip("/") + "/health", "timeout": timeout, "kind": "discovery", "headers": headers},
    }
    endpoints, samples_by_name, identities = {}, {}, {}
    for worker in config["workers"]:
        name = worker["name"]
        host, identity, error = worker_endpoint(worker, timeout)
        report = result["workers"][name] = {"generation": "unobserved"}
        if error or not host:
            report.update(readiness="failed" if error == "container_not_running" else "unknown", error=error or "worker_address_missing")
            continue
        identities[name] = identity
        endpoints[name] = host
        for kind, port, path in [
            ("ready", worker["ready_port"], worker.get("ready_path", "/v1/health/ready")),
            ("metrics", worker["metrics_port"], "/metrics"),
        ]:
            initial[name + ":" + kind] = {"url": endpoint(host, port, path), "timeout": timeout, "kind": kind}
    before = fetch_many(initial)
    result["frontend_ready"] = before["frontend"].get("ok", False)
    instances = before["discovery"].get("instances", [])
    result["worker_discovery_ok"] = before["discovery"].get("ok", False)
    for worker in config["workers"]:
        name = worker["name"]
        report = result["workers"][name]
        if name not in endpoints:
            continue
        check = before[name + ":ready"]
        report["readiness"] = "ready" if check.get("ok") else "failed"
        if not check.get("ok"):
            report["readiness_error"] = check.get("error", "not_ready")
        metrics = before[name + ":metrics"]
        samples = metric_samples(metrics.get("text", ""))
        samples_by_name[name] = samples
        report["metrics_reachable"] = metrics.get("ok", False)
        report["metrics_before"] = metric_totals(samples)
        matches = {instance["instance_id"] for instance in instances if instance["host"] == endpoints[name]}
        report["instance_id"] = next(iter(matches)) if len(matches) == 1 else configured_instance_id(worker, samples)
        report["instance_id_source"] = "frontend_health_ip_match" if len(matches) == 1 else "configured" if report["instance_id"] else "unavailable"

    paused = readiness_only or bool(config.get("pause_generation_file") and Path(config["pause_generation_file"]).exists())
    since_generation = now - state.get("last_generation_at", 0)
    interval_elapsed = since_generation < 0 or since_generation >= config["minimum_generation_interval_seconds"]
    result["generation_mode"] = "paused" if paused else "rate_limited" if not interval_elapsed else "active"
    canaries = {}
    if not paused and interval_elapsed:
        # Store the attempt time even if HTTP fails. Failures must not cause retries
        # more frequently than successful generation.
        state["last_generation_at"] = now
        ids = [result["workers"][worker["name"]].get("instance_id") for worker in config["workers"]]
        pinned = all(ids) and len(set(ids)) == len(ids)
        result["routing"] = "pinned_requested" if pinned else "unattributed_batch"
        for index, worker in enumerate(config["workers"]):
            name = worker["name"]
            nvext = {"extra_fields": ["worker_id"]}
            if pinned:
                nvext["backend_instance_id"] = int(ids[index])
            body = {
                "model": config["model"], "messages": [{"role": "user", "content": "Reply OK."}],
                "temperature": 0, "max_tokens": 8, "stream": False,
                "chat_template_kwargs": {"enable_thinking": False}, "nvext": nvext,
            }
            canaries[name] = {
                "url": config["frontend_url"].rstrip("/") + "/v1/chat/completions",
                "kind": "generation", "body": body, "headers": headers,
                "timeout": config["generation_timeout_seconds"], "limit": 65536,
            }
        replies = fetch_many(canaries)
        by_id = {str(worker_id): name for name, worker_id in zip([w["name"] for w in config["workers"]], ids) if worker_id}
        for name, reply in replies.items():
            expected = result["workers"][name].get("instance_id") if pinned else None
            returned = reply.get("worker_id")
            reply["target"] = name if pinned else "router_selected"
            if expected:
                reply["expected_worker_id"] = expected
            result["canaries"].append(reply)
            if reply.get("ok") and returned and returned in by_id:
                result["workers"][by_id[returned]]["generation"] = "verified_canary"
            if pinned:
                if reply.get("ok") and returned == expected:
                    result["workers"][name]["generation"] = "verified_canary"
                elif reply.get("ok"):
                    reply["routing_status"] = "unattributed" if not returned else "target_mismatch"
                else:
                    result["workers"][name]["generation"] = "canary_failed"

    after_specs = {
        name: {"url": endpoint(host, next(w["metrics_port"] for w in config["workers"] if w["name"] == name), "/metrics"), "kind": "metrics", "timeout": timeout}
        for name, host in endpoints.items()
    }
    after = fetch_many(after_specs) if canaries else {}
    previous_workers = state.get("workers", {})
    updated_workers = {}
    for worker in config["workers"]:
        name = worker["name"]
        report = result["workers"][name]
        current = metric_totals(metric_samples(after.get(name, {}).get("text", ""))) if canaries else report.get("metrics_before", {})
        report["metrics_after"] = current
        old = previous_workers.get(name, {})
        if old.get("identity") != identities.get(name):
            old = {}
        old_total = old.get("request_success_total")
        total = current.get("vllm:request_success_total")
        baseline = report.get("metrics_before", {}).get("vllm:request_success_total")
        delta = total - baseline if total is not None and baseline is not None and total >= baseline else None
        report["request_success_delta"] = delta
        progress = total is not None and old_total is not None and total > old_total
        if delta is not None and delta > 0 and report["generation"] == "unobserved":
            report["generation"] = "observed_activity"
        last_progress = now if progress or (delta is not None and delta > 0) or report["generation"] == "verified_canary" else old.get("last_progress_at")
        active = sum(current.get(metric, 0) for metric in ("vllm:num_requests_running", "vllm:num_requests_waiting")) > 0
        active_since = old.get("active_without_progress_since") if active and not progress else None
        if active and active_since is None:
            active_since = now
        # No counter movement on an idle worker is normal. A busy, nonprogressing
        # worker is only suspected: a valid million-token prefill may be long.
        report["activity_stale_suspected"] = bool(active_since and now - active_since >= config["activity_stale_seconds"])
        report["last_generation_activity_at"] = last_progress
        updated_workers[name] = {"identity": identities.get(name), "request_success_total": total, "last_progress_at": last_progress, "active_without_progress_since": active_since}
    state["workers"] = updated_workers
    state["last_cycle_at"] = now
    failures = any(not reply.get("ok") for reply in result["canaries"])
    readiness_failed = not result["frontend_ready"] or any(w.get("readiness") == "failed" for w in result["workers"].values())
    readiness_unknown = any(w.get("readiness") == "unknown" for w in result["workers"].values())
    all_observed = all(w["generation"] in ("verified_canary", "observed_activity") for w in result["workers"].values())
    if failures or readiness_failed:
        result["status"], code = "check_failed", 1
    elif readiness_unknown:
        result["status"], code = "worker_readiness_unknown", 2
    elif paused or not interval_elapsed:
        result["status"], code = "readiness_only", 0
    elif all_observed:
        result["status"], code = "generation_observed_all_workers", 0
    else:
        result["status"], code = "generation_coverage_unknown", 2
    return result, state, code


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--readiness-only", action="store_true")
    args = parser.parse_args()
    try:
        config = json.loads(args.config.read_text())
        validate(config)
        state_dir = Path(config.get("state_directory", "/var/lib/nim-generation-monitor"))
        state_dir.mkdir(parents=True, exist_ok=True)
        lock = (state_dir / "monitor.lock").open("a")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({"timestamp": utc(), "status": "already_running"}))
            return 0
        state_path = state_dir / "state.json"
        try:
            state = json.loads(state_path.read_text())
        except (OSError, ValueError):
            state = {}
        result, state, code = run_cycle(config, state, args.readiness_only)
        atomic_json(state_path, state)
        atomic_json(state_dir / "latest.json", result)
        write_prometheus(state_dir / "nim_generation.prom", result)
        # JSON is bounded and deliberately excludes all request/response bodies.
        print(json.dumps(result, separators=(",", ":"), allow_nan=False), flush=True)
        return code
    except Exception as exc:
        # Do not print exception text: URLs and subprocess output may be sensitive.
        print(json.dumps({"timestamp": utc(), "status": "monitor_error", "error_type": type(exc).__name__}), flush=True)
        return 2


if __name__ == "__main__":
    mp.freeze_support()
    sys.exit(main())
