#!/usr/bin/env python3
"""Authenticated loopback NIM proxy with opt-in negotiated streaming gzip."""
import dataclasses
import datetime
import hmac
import http.client
import json
import math
import os
import re
import signal
import socket
import threading
import time
import uuid
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

_REQUEST_CONTEXT = threading.local()


def accepts_gzip(values):
    """Require an explicit, unambiguous gzip coding with a valid positive q."""
    qualities = []
    for header in values:
        for entry in header.split(","):
            parts = [part.strip() for part in entry.split(";")]
            if not parts or parts[0].lower() != "gzip":
                continue
            quality = 1.0
            if len(parts) > 2:
                return False
            if len(parts) == 2:
                match = re.fullmatch(r"q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)", parts[1], flags=re.IGNORECASE)
                if not match:
                    return False
                quality = float(match[1])
            qualities.append(quality)
    return bool(qualities) and all(quality > 0 for quality in qualities)



class StreamingGzip:
    """One stateful gzip member; first input flushes now, later input within50ms.

    A dedicated timer can flush while the handler is waiting for another upstream
    SSE event. Its lock serializes every compressor and downstream-body operation.
    """
    def __init__(self, output, disconnect_upstream=None, disconnect_client=None, interval=0.05):
        self.output, self.disconnect_upstream, self.interval = output, disconnect_upstream, interval
        self.disconnect_client = disconnect_client
        self.encoder = zlib.compressobj(level=6, wbits=16 + zlib.MAX_WBITS)
        self.lock, self.stop = threading.Lock(), threading.Event()
        self.pending, self.dirty, self.first = bytearray(), False, True
        self.bytes_written, self.error = 0, None
        self.thread = threading.Thread(target=self._timer, daemon=True)
        self.thread.start()

    def _write(self, data):
        if data:
            self.output.write(format(len(data), "x").encode() + b"\r\n" + data + b"\r\n")
            self.output.flush()
            self.bytes_written += len(data)

    def _flush(self, mode):
        self.pending.extend(self.encoder.flush(mode))
        self._write(bytes(self.pending))
        self.pending.clear()
        self.dirty = False

    def _timer(self):
        while not self.stop.wait(self.interval):
            try:
                with self.lock:
                    if self.stop.is_set():
                        return
                    if self.dirty:
                        self._flush(zlib.Z_SYNC_FLUSH)
            except Exception as exc:
                self.error = exc
                self.stop.set()
                if self.disconnect_upstream:
                    try:
                        self.disconnect_upstream()
                    except OSError:
                        pass
                return

    def feed(self, data):
        with self.lock:
            if self.error:
                raise self.error
            self.pending.extend(self.encoder.compress(data))
            self.dirty = True
            if self.first:
                self._flush(zlib.Z_SYNC_FLUSH)
                self.first = False

    def finish(self):
        self.stop.set()
        with self.lock:
            if self.error:
                raise self.error
            self._flush(zlib.Z_FINISH)
        self.thread.join(timeout=0.2)

    def abort(self):
        self.stop.set()
        self.thread.join(timeout=0.2)
        if self.thread.is_alive() and self.disconnect_client:
            try:
                self.disconnect_client()
            except OSError:
                pass
            self.thread.join(timeout=0.5)



@dataclasses.dataclass(frozen=True)
class Config:
    token: bytes
    upstream_port: int = 8000
    model_default_temperature: float = 1.0
    model_default_top_p: float = 0.95
    max_body_bytes: int = 16_000_000
    max_inflight: int = 64
    client_timeout: float = 15.0
    body_timeout: float = 60.0
    connect_timeout: float = 10.0
    upstream_timeout: float = 600.0
    gzip_enabled: bool = False

    def __post_init__(self):
        if not self.token or any(c < 33 or c > 126 for c in self.token):
            raise ValueError("Bearer secret must be nonempty visible ASCII without whitespace")
        if self.max_body_bytes < 1 or self.max_inflight < 1:
            raise ValueError("Gateway limits must be positive")
        if not math.isfinite(self.model_default_temperature) or not math.isfinite(self.model_default_top_p):
            raise ValueError("Declared model defaults must be finite")


class RequestError(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def log(**fields):
    # Never log paths, headers, bodies, credentials, or exception messages.
    fields["timestamp_utc"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds")
    request_uuid = getattr(_REQUEST_CONTEXT, "request_uuid", None)
    if request_uuid:
        fields.setdefault("request_uuid", request_uuid)
    print(json.dumps(fields, separators=(",", ":")), flush=True)


class GatewayServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False
    allow_reuse_address = True

    def __init__(self, port, config):
        self.config = config
        self.slots = threading.BoundedSemaphore(config.max_inflight)
        super().__init__(("127.0.0.1", port), Handler)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            body = b'{"error":{"type":"gateway_busy"}}'
            try:
                request.settimeout(2)
                request.sendall(b"HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n"
                                b"Content-Type: application/json\r\nRetry-After: 1\r\nContent-Length: "
                                + str(len(body)).encode() + b"\r\n\r\n" + body)
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()

    def handle_error(self, request, address):
        log(event="handler_error", error="internal_error")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "NIMProfileGateway"
    sys_version = ""

    def setup(self):
        super().setup()
        self.started = time.monotonic()
        self.request_metadata = {}
        self.request_uuid = uuid.uuid4().hex
        _REQUEST_CONTEXT.request_uuid = self.request_uuid
        self.connection.settimeout(self.server.config.client_timeout)

    def log_message(self, *args):
        pass

    def authorized(self):
        values = self.headers.get_all("Authorization", [])
        if len(values) != 1:
            return False
        parts = values[0].split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return False
        try:
            supplied = parts[1].encode("ascii")
        except UnicodeEncodeError:
            return False
        return hmac.compare_digest(supplied, self.server.config.token)

    def error(self, status, code):
        self.close_connection = True
        body = json.dumps({"error": {"type": code}}, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        if status == 401:
            self.send_header("WWW-Authenticate", 'Bearer realm="nim-gateway"')
        if status == 405:
            self.send_header("Allow", "GET, POST")
        self.end_headers()
        self.wfile.write(body)

    def route(self):
        try:
            url = urlsplit(self.path)
        except ValueError:
            raise RequestError(400, "invalid_target") from None
        if url.scheme or url.netloc or url.fragment:
            raise RequestError(400, "invalid_target")
        path, profile = url.path, "baseline"
        for name in ("fast", "medium"):
            if path.startswith("/" + name + "/"):
                path, profile = path[len(name) + 1:], name
                break
        if path == "/health/local" and profile == "baseline" and not url.query:
            allowed = "GET"
        elif path == "/v1/models":
            allowed = "GET"
        elif path == "/v1/chat/completions":
            allowed = "POST"
        else:
            raise RequestError(404, "not_found")
        if self.command != allowed:
            raise RequestError(405, "method_not_allowed")
        return path + (("?" + url.query) if url.query else ""), profile

    def framing(self):
        lengths = self.headers.get_all("Content-Length", [])
        transfers = self.headers.get_all("Transfer-Encoding", [])
        if (transfers and lengths) or len(lengths) > 1 or len(transfers) > 1:
            raise RequestError(400, "ambiguous_body_framing")
        if transfers:
            if transfers[0].strip().lower() != "chunked":
                raise RequestError(400, "unsupported_transfer_encoding")
            return "chunked", 0
        if not lengths:
            raise RequestError(411, "content_length_required")
        value = lengths[0].strip()
        if not re.fullmatch(r"[0-9]+", value):
            raise RequestError(400, "invalid_content_length")
        if len(value) > 20 or int(value) > self.server.config.max_body_bytes:
            raise RequestError(413, "request_too_large")
        return "fixed", int(value)

    def read_timeout(self, deadline):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise RequestError(408, "request_timeout")
        self.connection.settimeout(min(self.server.config.client_timeout, remaining))

    def read_exact(self, size, deadline):
        chunks = []
        while size:
            self.read_timeout(deadline)
            data = self.rfile.read1(min(size, 65536))
            if not data:
                raise RequestError(400, "incomplete_request")
            chunks.append(data)
            size -= len(data)
        return b"".join(chunks)

    def read_line(self, limit, deadline):
        self.read_timeout(deadline)
        line = self.rfile.readline(limit + 1)
        if len(line) > limit or not line.endswith(b"\r\n"):
            raise RequestError(400, "invalid_chunk_framing")
        return line

    def body(self):
        mode, size = self.framing()
        deadline = time.monotonic() + self.server.config.body_timeout
        if mode == "fixed":
            return self.read_exact(size, deadline)
        chunks, total = [], 0
        while True:
            line = self.read_line(1024, deadline)
            value = line[:-2].split(b";", 1)[0]
            if not re.fullmatch(rb"[0-9a-fA-F]{1,16}", value):
                raise RequestError(400, "invalid_chunk_size")
            size = int(value, 16)
            if not size:
                trailer_bytes = 0
                while True:
                    line = self.read_line(8192, deadline)
                    trailer_bytes += len(line)
                    if trailer_bytes > 16384:
                        raise RequestError(400, "trailers_too_large")
                    if line == b"\r\n":
                        return b"".join(chunks)
                    if b":" not in line or line[:1] in (b" ", b"\t"):
                        raise RequestError(400, "invalid_trailer")
            total += size
            if total > self.server.config.max_body_bytes:
                raise RequestError(413, "request_too_large")
            chunks.append(self.read_exact(size, deadline))
            if self.read_exact(2, deadline) != b"\r\n":
                raise RequestError(400, "invalid_chunk_framing")

    def handle_expect_100(self):
        try:
            if not self.authorized():
                raise RequestError(401, "unauthorized")
            self.route()
            if self.command == "POST":
                self.framing()
        except RequestError as exc:
            self.error(exc.status, exc.code)
            return False
        return super().handle_expect_100()

    def payload(self, profile):
        if self.headers.get("Content-Encoding", "identity").lower() != "identity":
            raise RequestError(415, "unsupported_content_encoding")
        if self.headers.get("Content-Type", "application/json").split(";", 1)[0].strip().lower() != "application/json":
            raise RequestError(415, "json_required")
        raw = self.body()
        try:
            def reject_constant(value):
                raise ValueError("Non-finite JSON")
            body = json.loads(raw, parse_constant=reject_constant)
            if not isinstance(body, dict):
                raise ValueError("Object required")
            def number(value):
                return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None
            def integer(value):
                return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None
            temperature = number(body.get("temperature"))
            top_p = number(body.get("top_p"))
            kwargs = body.get("chat_template_kwargs")
            thinking = {key: kwargs[key] for key in ("enable_thinking", "medium_effort") if isinstance(kwargs, dict) and isinstance(kwargs.get(key), bool)}
            if profile == "fast":
                thinking["enable_thinking"] = False
            elif profile == "medium":
                thinking.update(enable_thinking=True, medium_effort=True)
            max_tokens, max_completion = integer(body.get("max_tokens")), integer(body.get("max_completion_tokens"))
            limits = {value for value in (max_tokens, max_completion) if value is not None}
            self.request_metadata = {
                "request_temperature": temperature,
                "effective_temperature": temperature if temperature is not None else self.server.config.model_default_temperature,
                "temperature_source": "request" if temperature is not None else "configured_model_generation_default",
                "request_top_p": top_p,
                "effective_top_p": top_p if top_p is not None else self.server.config.model_default_top_p,
                "max_tokens": max_tokens, "max_completion_tokens": max_completion,
                "effective_output_token_limit": next(iter(limits)) if len(limits) == 1 else None,
                "stream": body.get("stream", False) if isinstance(body.get("stream", False), bool) else None,
                "message_count": len(body["messages"]) if isinstance(body.get("messages"), list) else None,
                "body_bytes": len(raw), "tools_count": len(body["tools"]) if isinstance(body.get("tools"), list) else 0 if "tools" not in body else None,
                "thinking_override": thinking,
            }
            if profile == "baseline":
                return raw
            kwargs = body.get("chat_template_kwargs")
            if kwargs is None:
                kwargs = {}
            if not isinstance(kwargs, dict):
                raise ValueError("Object required")
            if profile == "fast":
                kwargs["enable_thinking"] = False
            else:
                kwargs.update(enable_thinking=True, medium_effort=True)
            body["chat_template_kwargs"] = kwargs
            return json.dumps(body, ensure_ascii=False, allow_nan=False,
                              separators=(",", ":")).encode("utf-8")
        except (ValueError, TypeError, RecursionError):
            raise RequestError(400, "invalid_json") from None

    def handle_proxy(self):
        self.close_connection = True
        status, profile, error, headers_sent, conn = 500, "baseline", None, False, None
        operation, upstream_port = "rejected", None
        request_accepts_gzip = accepts_gzip(self.headers.get_all("Accept-Encoding", []))
        gzip_negotiated, upstream_encoded = False, False
        gzip_skip_reason = "upstream_not_reached"
        raw_body_bytes, outbound_body_bytes = 0, 0
        gzip_writer = None
        try:
            if not self.authorized():
                raise RequestError(401, "unauthorized")
            path, profile = self.route()
            operation = {"/health/local": "local_health", "/v1/models": "models", "/v1/chat/completions": "chat_completion"}.get(path.split("?", 1)[0], "rejected")
            if path == "/health/local":
                body = b'{"status":"ok"}'
                status = 200
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "close")
                self.end_headers()
                headers_sent = True
                self.wfile.write(body)
                return
            data = self.payload(profile) if self.command == "POST" else None
            self.request_metadata["request_accepts_gzip"] = request_accepts_gzip
            self.request_metadata["gzip_opt_in"] = self.server.config.gzip_enabled
            deadline = time.monotonic() + self.server.config.upstream_timeout
            upstream_port = self.server.config.upstream_port
            log(event="request_parameters", operation=operation, profile=profile, upstream_port=upstream_port, **self.request_metadata)
            conn = http.client.HTTPConnection("127.0.0.1", upstream_port,
                                             timeout=self.server.config.connect_timeout)
            conn.connect()
            upstream_socket = conn.sock
            upstream_socket.settimeout(self.server.config.upstream_timeout)
            headers = {"Content-Type": "application/json"}
            for name in ("Accept", "User-Agent", "X-Request-ID", "traceparent", "tracestate"):
                if self.headers.get(name):
                    headers[name] = self.headers[name]
            # Gateway credentials are consumed here, never forwarded to NIM.
            conn.request(self.command, path, body=data, headers=headers)
            response = conn.getresponse()
            status = response.status
            upstream_encoding = response.getheader("Content-Encoding", "identity").strip().lower()
            upstream_encoded = upstream_encoding not in ("", "identity")
            has_body = status not in (204, 304) and status >= 200
            no_transform = "no-transform" in response.getheader("Cache-Control", "").lower()
            gzip_negotiated = bool(self.server.config.gzip_enabled and request_accepts_gzip and operation == "chat_completion" and has_body and not upstream_encoded and not no_transform)
            gzip_skip_reason = None if gzip_negotiated else "disabled" if not self.server.config.gzip_enabled else "client_not_accepting_gzip" if not request_accepts_gzip else "upstream_already_encoded" if upstream_encoded else "upstream_no_transform" if no_transform else "not_chat_completion_or_no_body"
            self.send_response(status)
            hop = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
                   "te", "trailer", "transfer-encoding", "upgrade", "content-length",
                   "server", "date", "x-nim-eval-profile"}
            hop.update(x.strip().lower() for x in response.getheader("Connection", "").split(","))
            if gzip_negotiated:
                hop.update(("content-encoding", "vary"))
            for name, value in response.getheaders():
                if name.lower() not in hop:
                    self.send_header(name, value)
            self.send_header("Connection", "close")
            self.send_header("X-NIM-Eval-Profile", profile)
            if gzip_negotiated:
                self.send_header("Content-Encoding", "gzip")
                vary = [item.strip() for item in response.getheader("Vary", "").split(",") if item.strip()]
                if "*" not in vary and "accept-encoding" not in {item.lower() for item in vary}:
                    vary.append("Accept-Encoding")
                self.send_header("Vary", ", ".join(vary))
            if has_body:
                self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            headers_sent = True
            self.connection.settimeout(self.server.config.client_timeout)
            if gzip_negotiated:
                def disconnect_upstream():
                    upstream_socket.shutdown(socket.SHUT_RDWR)
                def disconnect_client():
                    self.connection.shutdown(socket.SHUT_RDWR)
                gzip_writer = StreamingGzip(self.wfile, disconnect_upstream, disconnect_client)
            log(event="response_encoding", operation=operation, profile=profile, request_accepts_gzip=request_accepts_gzip,
                gzip_negotiated=gzip_negotiated, gzip_skip_reason=gzip_skip_reason, upstream_content_encoded=upstream_encoded)
            while has_body:
                if response.isclosed():
                    if response.length not in (None, 0):
                        raise http.client.IncompleteRead(b"")
                    break
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("upstream deadline")
                upstream_socket.settimeout(remaining)
                self.connection.settimeout(self.server.config.client_timeout)
                chunk = response.read1(65536)
                if not chunk:
                    if response.length not in (None, 0):
                        raise http.client.IncompleteRead(b"")
                    break
                raw_body_bytes += len(chunk)
                if gzip_writer is not None:
                    gzip_writer.feed(chunk)
                else:
                    self.wfile.write(format(len(chunk), "x").encode() + b"\r\n" + chunk + b"\r\n")
                    self.wfile.flush()
                    outbound_body_bytes += len(chunk)
            if has_body:
                if gzip_writer is not None:
                    gzip_writer.finish()
                self.wfile.write(b"0\r\n\r\n")
                self.wfile.flush()
        except RequestError as exc:
            status, error = exc.status, exc.code
            if not headers_sent:
                self.error(status, error)
        except (BrokenPipeError, ConnectionResetError):
            error = "connection_closed"
        except (TimeoutError, socket.timeout):
            status, error = (504, "upstream_timeout") if conn is not None else (408, "request_timeout")
            if not headers_sent:
                self.error(status, error)
        except (OSError, http.client.HTTPException):
            status, error = 502, "upstream_unavailable"
            if not headers_sent:
                self.error(status, error)
        except Exception:
            status, error = 500, "internal_error"
            if not headers_sent:
                self.error(status, error)
        finally:
            self.request_metadata.setdefault("request_accepts_gzip", request_accepts_gzip)
            if gzip_writer is not None:
                gzip_writer.abort()
                outbound_body_bytes = gzip_writer.bytes_written
            if conn is not None:
                conn.close()
            log(event="request", profile=profile, status=status, error=error,
                operation=operation, upstream_port=upstream_port,
                gzip_negotiated=gzip_negotiated, upstream_content_encoded=upstream_encoded,
                gzip_skip_reason=gzip_skip_reason,
                uncompressed_body_bytes=None if upstream_encoded else raw_body_bytes,
                compressed_body_bytes=outbound_body_bytes,
                duration_ms=round((time.monotonic() - self.started) * 1000), **self.request_metadata)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = do_TRACE = do_CONNECT = handle_proxy


def main():
    try:
        config = Config(token=os.environ.get("NIM_GATEWAY_TOKEN", "").encode("ascii"),
                        max_inflight=int(os.environ.get("NIM_GATEWAY_MAX_INFLIGHT", "64")),
                        model_default_temperature=float(os.environ.get("NIM_GATEWAY_MODEL_DEFAULT_TEMPERATURE", "1.0")),
                        model_default_top_p=float(os.environ.get("NIM_GATEWAY_MODEL_DEFAULT_TOP_P", "0.95")),
                        gzip_enabled=os.environ.get("NIM_GATEWAY_GZIP_ENABLED", "0").lower() in ("1", "true"))
    except (ValueError, UnicodeEncodeError):
        raise SystemExit("Set NIM_GATEWAY_TOKEN to a nonempty visible-ASCII secret without whitespace") from None
    server = GatewayServer(18080, config)
    def stop(signum, frame):
        threading.Thread(target=server.shutdown, daemon=True).start()
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    log(event="gateway_started", listen="127.0.0.1:18080", upstream="127.0.0.1:8000",
        max_inflight=config.max_inflight, model_default_temperature=config.model_default_temperature,
        model_default_top_p=config.model_default_top_p)
    log(event="gateway_gzip_configuration", enabled=config.gzip_enabled, negotiation="explicit_gzip_q_positive_only")
    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
