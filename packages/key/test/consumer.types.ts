import { product } from './key.types.js'

const [kind, filter] = product.getKey()
const scope: 'product' = kind
const flag: 'sale' = filter.flags[0]
filter.id.toFixed()
// @ts-expect-error The tuple has exactly two parts.
void product.getKey()[2]
// @ts-expect-error The nested field remains numeric across declarations.
filter.id.trim()
// @ts-expect-error A const-inferred field is readonly.
filter.id = 42
void [scope, flag]
