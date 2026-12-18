[![AKARI Works — Core](assets/core-banner.svg)](https://akariworks.dev/core/)

Small TypeScript libraries you can use independently. Each package has its own version and ships with type declarations.

[Browse Core](https://akariworks.dev/core/) · [AI & Agents](https://akariworks.dev/ai/) · [MIT](LICENSE)

## <img src="assets/single-flight-icon.svg" width="26" height="26" alt="" align="absmiddle"> SingleFlight

[Interactive guide](https://akariworks.dev/core/single-flight/) · [API](packages/single-flight/README.md) · [Changelog](packages/single-flight/CHANGELOG.md)

When a page header and a profile panel load the same user at once, one request is enough. SingleFlight shares the pending promise by key. After success or failure, the next call starts fresh.

```sh
npm install @akariworks/single-flight
```

```ts
import { createSingleFlight } from '@akariworks/single-flight'

const profiles = createSingleFlight(async (id: number) => ({ id }))
const header = profiles.run(42)
const panel = profiles.run(42)

console.log(header === panel) // true
await header
console.log(header === profiles.run(42)) // false
```

Each instance owns its pending work. Include every input affecting access in your key or create an instance per user. Object keys match by reference.

### What if the panel closes first?

With [independent cancellation](packages/single-flight/README.md#independent-cancellation), the panel can stop waiting while the header still receives the profile. Refreshing after the read finishes starts a new one.

<a href="https://akariworks.dev/core/single-flight/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/single-flight-demo.png">
    <img src="assets/single-flight-demo.gif" width="480" alt="The header and panel request profile 42. The panel cancels, the header receives Ada, and a refresh starts a second read.">
  </picture>
</a>

### Choose an import

| When you need | Import |
| --- | --- |
| The same pending promise for every caller | `createSingleFlight` from `@akariworks/single-flight` |
| [Independent cancellation](packages/single-flight/README.md#independent-cancellation) with a shared transport signal | `createAbortableSingleFlight` from `@akariworks/single-flight/abortable` |

Both entries are ES2022 modules with TypeScript declarations and zero runtime dependencies. SingleFlight runs within one JavaScript instance. It does not cache completed results or coordinate separate processes.

<details>
<summary>Install from GitHub Releases</summary>

Install the exact archive from [GitHub Releases](https://github.com/akariworks-dev/core/releases/tag/single-flight%400.2.0).

```sh
npm install https://github.com/akariworks-dev/core/releases/download/single-flight%400.2.0/akariworks-single-flight-0.2.0.tgz
```

</details>

## <img src="assets/queue-icon.svg" width="26" height="26" alt="" align="absmiddle"> Queue

[Guide](https://akariworks.dev/core/queue/) · [API](packages/queue/README.md) · [Changelog](packages/queue/CHANGELOG.md)

Save every edit in order. With `createKeyedQueue`, a slow save on one document leaves other documents free to progress. Use `createQueue` for one shared sequence. Pass `bindQueue(owner, key)` to another library so its writes join the same sequence for that key.

```sh
npm install @akariworks/queue
```

```ts
import { createQueue } from '@akariworks/queue'

const writes = createQueue()
const log: string[] = []
const draft = writes.enqueue(() => log.push('draft'))
const publish = writes.enqueue(() => log.push('published'))
await Promise.all([draft, publish])
console.log(log) // ['draft', 'published']
```

## <img src="assets/key-icon.svg" width="26" height="26" alt="" align="absmiddle"> Key

[Guide](https://akariworks.dev/core/key/) · [API](packages/key/README.md) · [Changelog](packages/key/CHANGELOG.md)

Use the same cache entry for equivalent requests, even when object fields arrive in a different order. IDs are readable. Keep secrets out of keys.

```ts
import { hashKey, createKeyMatcher } from '@akariworks/key'

const id = hashKey(['products', { page: 1, limit: 20 }])
console.log(id === hashKey(['products', { limit: 20, page: 1 }])) // true
console.log(createKeyMatcher(['products'])(id)) // true
```

## <img src="assets/subscription-icon.svg" width="26" height="26" alt="" align="absmiddle"> Subscription

[Guide](https://akariworks.dev/core/subscription/) · [API](packages/subscription/README.md) · [Changelog](packages/subscription/CHANGELOG.md)

Deliver each change in registration order. Each listener gets its own unsubscribe function.

```sh
npm install @akariworks/subscription
```

```ts
import { createSubscription } from '@akariworks/subscription'

const prices = createSubscription<number>()
const stop = prices.subscribe(price => console.log(price))
prices.emit(42)
stop()
```

## <img src="assets/batch-icon.svg" width="26" height="26" alt="" align="absmiddle"> Batch

[Interactive guide](https://akariworks.dev/core/batch/) · [API](packages/batch/README.md) · [Changelog](packages/batch/CHANGELOG.md)

Update a cart twice and render the final total once. Each pending callback keeps its first place in the queue.

```sh
npm install @akariworks/batch
```

```ts
import { createBatcher } from '@akariworks/batch'

const { batch, schedule } = createBatcher()
let total = 0
const render = () => console.log(total)
batch(() => {
  total += 10
  schedule(render)
  batch(() => {
    total += 5
    schedule(render)
  })
}) // 15
```

## Development

Use Node.js 24 and npm. From the repository root, run the following commands.

```sh
npm run setup
npm run check
```

The checks lint the source, verify types, run behavior tests and exercise each packed library in an isolated project. Each package has its own version and [release tag](RELEASING.md).
