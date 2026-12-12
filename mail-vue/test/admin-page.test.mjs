import assert from 'node:assert/strict'
import test from 'node:test'
import {createAdminPage} from '../src/views/user/admin-page.js'

test('stale user responses and closed mailbox dialogs cannot repopulate the page', async () => {
  const pending = []
  const page = createAdminPage((_, {signal}) => new Promise(resolve => pending.push({resolve, signal})))
  const first = page.load({num: 1, size: 10})
  const next = page.load({num: 2, size: 10})
  assert.equal(pending[0].signal.aborted, true)
  pending[0].resolve({list: ['old'], total: 24})
  assert.equal(await first, false)
  assert.equal(page.loading.value, true)
  page.reset()
  pending[1].resolve({list: ['closed'], total: 24})
  assert.equal(await next, false)
  assert.deepEqual(page.rows.value, [])
  assert.equal(page.loading.value, false)
})

test('deleting the last entry returns to the new final page', async () => {
  const calls = []
  const page = createAdminPage(async ({num}) => {
    calls.push(num)
    return {list: num === 2 ? ['last'] : [], total: 20}
  })
  const params = {num: 3, size: 10}
  assert.equal(await page.load(params), true)
  assert.deepEqual(calls, [3, 2])
  assert.equal(params.num, 2)
  assert.deepEqual(page.rows.value, ['last'])
})

test('a failed page clears stale rows and can retry', async () => {
  let fail = false
  const page = createAdminPage(async () => {
    if (fail) throw Error('offline')
    return {list: ['entry'], total: 1}
  })
  const params = {num: 1, size: 10}
  await page.load(params)
  fail = true
  assert.equal(await page.load(params), false)
  assert.deepEqual(page.rows.value, [])
  assert.equal(page.failed.value, true)
  fail = false
  assert.equal(await page.load(params), true)
  assert.equal(page.failed.value, false)
})
