import { createSingleFlight } from '@akariworks/single-flight'

const users = createSingleFlight(async (id: number) => ({ id }))
const first = users.run(42)
const second = users.run(42)

console.log(first === second) // true
await first
console.log(users.run(42) === first) // false
