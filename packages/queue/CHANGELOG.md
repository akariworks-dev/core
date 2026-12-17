# Queue

## 0.2.0

- Share one key with a serial consumer using `bindQueue(owner, key)`. The adapter forwards submissions and checkpoints to the chosen owner, including wrappers. Existing calls still work.
- Preserve the owner's checkpoint type and extra fields on submission promises. `await` and `Promise.all` infer the operation's value. The declarations use `NoInfer`. The oldest tested compiler is TypeScript 5.4.5.
- Release operation closures after invocation even while the returned promise is pending.
- Isolate drain promises from the internal chain. Active checkpoints no longer share identity and may resume one microtask later.

## 0.1.0

- Run every submitted operation in order with `createQueue`. Failures reject individual submissions and allow the next operation to start.
- Order writes independently per key with `createKeyedQueue` and check pending work with `hasPending`.
- Wait for earlier submissions with `drain` while new work continues to arrive.
