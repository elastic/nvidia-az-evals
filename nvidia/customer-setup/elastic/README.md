# Elastic inference reference files

These are customer-filled examples, not deployment credentials.

1. Use an Elastic-supported AlertZero-compatible build; the benchmark used 9.7.0-SNAPSHOT.
2. Replace gateway hostname/token placeholders in `inference-endpoint.example.json`. Keep the filled secret file private; do not send it with a report.
3. Create a new endpoint with `PUT /_inference/chat_completion/nim-alertzero` only after confirming the ID is unused or owned by this setup.
4. Submit `streaming-smoke-test.json` to `POST /_inference/chat_completion/nim-alertzero/_stream`.
5. Use the UI to save and verify per-space routing against `per-space-routing.expected.json`. That file is documentation, not a complete settings replacement payload.
6. Complete all six workers, native identities, source access and review dependencies in the report's setup guide.

The configured 300 requests/minute limit is not an AlertZero throughput guarantee.
