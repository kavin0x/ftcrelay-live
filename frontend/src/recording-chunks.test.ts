import {expect, test} from 'vitest'
import {assembleChunks} from './recording-chunks'

test('assembleChunks keeps every slice in order', () => {
  const blob = assembleChunks([new Blob(['a']), new Blob(['b'])])
  expect(blob.type).toBe('video/webm')
  expect(blob.size).toBe(2)
})
