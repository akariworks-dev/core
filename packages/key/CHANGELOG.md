# Key

## 0.1.0

- Encode structured keys as canonical JSON strings with `hashKey`. Recover validated parts with `parseKey`.
- Capture a typed snapshot with `captureKey` and reconstruct fresh copies without retaining the original objects.
- Match complete parts with `matchesKey` or scan previously validated IDs with `createKeyMatcher`.
- Compatible versions preserve stored IDs, including signed zero and UTF-16 field ordering.
