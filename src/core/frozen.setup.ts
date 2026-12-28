import { vi } from 'vitest'
import type * as Reducer from './reducer'
import { freezing } from './frozen.fixture'

// Imported by a test before the core, so that a state it hands to reduce() cannot be written on (frozen.fixture.ts).
vi.mock('./reducer', async (real) => freezing(await real<typeof Reducer>()))
