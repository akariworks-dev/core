# Batch

## 0.1.0

- Group nested synchronous updates with `batch` and preserve first notification order.
- Coalesce pending callbacks by identity and optionally defer delivery with a scheduler.
- Detach observers or cancel one pending snapshot read with `cancelPending`.
- Reject native promises from scheduling and cleanup. Keep pending notifications available after a failed scheduling request.
