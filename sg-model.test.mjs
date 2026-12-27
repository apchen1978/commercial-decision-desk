import test from 'node:test'
import assert from 'node:assert/strict'
import { assessOrder } from './sg-model.js'

test('Singapore scenarios require evidence even after a schedule is selected', () => {
  const base={qty:300,moq:200,sales:6150,cost:5880}
  for (const [payment,reason] of [['pending','terms'],['advance','deposit'],['net30','credit'],['net90','credit']]) {
    assert.deepEqual(assessOrder({...base,payment}),{decision:'HOLD_FOR_EVIDENCE',reason})
  }
  assert.equal(assessOrder({...base,sales:5844}).reason,'price')
  assert.equal(assessOrder({...base,qty:100}).reason,'minimum')
})
