# Akariworks Core

[SingleFlight](packages/single-flight/README.md) shares pending work by key. When two views request the same profile at once, both receive the same promise. A later request starts fresh once the first one settles.

```ts
import { createSingleFlight } from '@akariworks/single-flight'

const profiles = createSingleFlight(async (id: number) => ({ id }))
const first = profiles.run(42)
const second = profiles.run(42)

console.log(first === second) // true
await first
console.log(first === profiles.run(42)) // false
```

Include all inputs affecting access in your key or create an instance per user. For callers that need to leave independently, see [independent cancellation](packages/single-flight/README.md#independent-cancellation).

## Try the release candidate

Version 0.1.0-rc.3 is a source preview. The package is unpublished. No open-source license has been granted.

From a checkout with Node.js 24 and npm, run the following commands.

```sh
npm run setup
npm run check
npm pack ./packages/single-flight
```

In a separate project, install the resulting local archive with `npm install /path/to/akariworks-single-flight-0.1.0-rc.3.tgz`.

[API guide](packages/single-flight/README.md) · [Changes](packages/single-flight/CHANGELOG.md) · [Tests](packages/single-flight/test)
