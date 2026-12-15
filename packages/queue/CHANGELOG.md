# Queue

## 0.1.0

- Run every submitted operation in order with `createQueue`. Failures reject individual submissions and allow the next operation to start.
- Order writes independently per key with `createKeyedQueue` and check pending work with `hasPending`.
- Wait for earlier submissions with `drain` while new work continues to arrive.
