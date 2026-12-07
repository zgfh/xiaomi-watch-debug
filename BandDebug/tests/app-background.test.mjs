import test from 'node:test'
import assert from 'node:assert/strict'
import { journal } from '../src/common/logger.js'
import { runRemote } from '../src/common/runtime.js'

test('remote scripts receive the app-level background controller', async () => {
  const oldReady = journal.ready
  const oldRecords = journal.records
  const oldChars = journal.chars
  const oldStore = journal.store
  const calls = []

  journal.ready = true
  journal.records = []
  journal.chars = 0
  journal.store = { write: async () => {} }

  try {
    const result = await runRemote({
      script_id: 'app-background-test',
      code: "return api.appBackground.startRequestTimerTest({timerOffsets: [60000, 90000, 180000]})"
    }, {
      appBackground: {
        startRequestTimerTest(options) {
          calls.push(options)
          return Promise.resolve({ state: 'ARMED' })
        }
      }
    })

    assert.deepEqual(result, { state: 'ARMED' })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].timerOffsets, [60000, 90000, 180000])
  } finally {
    journal.ready = oldReady
    journal.records = oldRecords
    journal.chars = oldChars
    journal.store = oldStore
  }
})
