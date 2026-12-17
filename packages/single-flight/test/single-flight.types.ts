import { createSingleFlight, type SingleFlight } from '../src/index.js'

const requests: SingleFlight<number, string> = createSingleFlight<number, string>()
const result: Promise<string> = requests.run(1, async () => 'a')
requests.run(2, () => 'b')
// @ts-expect-error Keys must match this instance.
requests.run('1', () => 'a')
// @ts-expect-error Another caller may receive this result.
requests.run(1, async () => 1)
void result

const load = async (id: number) => ({ id, name: 'Ada' })
const users = createSingleFlight(load)
const user = await users.run(1)
user.id.toFixed()
user.name.toUpperCase()
// @ts-expect-error The key comes from the operation's parameter.
users.run('1')
// @ts-expect-error The caller cannot replace the bound operation.
users.run(1, () => 0)
// @ts-expect-error An ID is required.
users.run()
// @ts-expect-error The result contains only fields supplied by the operation.
void user.age

const flush = createSingleFlight(async () => 42)
const count: Promise<number> = flush.run()
// @ts-expect-error A zero-argument operation has only one flight.
flush.run('another')
const lookup = (page = 1) => page === 1 ? ['first'] : Promise.resolve(['other'])
const pages = createSingleFlight(lookup)
const first: Promise<string[]> = pages.run()
const second: Promise<string[]> = pages.run(2)
// @ts-expect-error Optional arguments keep their type.
pages.run('next')
// @ts-expect-error Every dependency must be part of a single key.
createSingleFlight((region: string, id: number) => region + id)
const open = createSingleFlight()
// @ts-expect-error A different operation may have started work for this key.
const unsafe: Promise<string> = open.run(1, () => 'one')
void [count, first, second, unsafe]

const pagesByNumber = createSingleFlight((page = 1) => page + 1)
const nextPage: Promise<number> = pagesByNumber.run()
pagesByNumber.run(3)
// @ts-expect-error The inline default determines the key.
pagesByNumber.run('next')
// @ts-expect-error The result type cannot be silently widened to any.
const wrongPage: Promise<string> = pagesByNumber.run()
// @ts-expect-error Optional arguments beyond the key would not participate in deduplication.
createSingleFlight((page = 1, size = 10) => page * size)
void [nextPage, wrongPage]

export const profiles = createSingleFlight(async (id: number) => ({ id, active: true }))

const choose = (byPage: boolean) => createSingleFlight(byPage
  ? (page = 1) => page.toFixed()
  : (name = 'Tea') => name.toLowerCase())
choose(true).run()
// @ts-expect-error The selected loader might require a string.
choose(true).run(3)
const costs = createSingleFlight<string, Promise<number>>()
costs.run('tea', async () => 1).then(price => price.toFixed())
// @ts-expect-error Native promises deliver the recursively awaited value.
costs.run('tea', async () => 1).then(price => price.then(Number))
export { createSingleFlight }
