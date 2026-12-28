import { vi } from 'vitest'
import type * as Reducer from '../../src/core/reducer'
import { freezing } from '../../src/core/frozen.fixture'

// As the app's tests do (src/core/frozen.setup.ts): a state that goes into reduce() is never written on after it.
vi.mock('../../src/core/reducer', async (real) => freezing(await real<typeof Reducer>()))
