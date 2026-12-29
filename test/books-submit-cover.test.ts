import assert from 'node:assert/strict'
import test from 'node:test'

import { createIdempotencyKey } from '../src/pages/books/idempotency.ts'
import { decodeCoverDataUrl } from '../src/pages/books/manga/cover.ts'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('非安全上下文 randomUUID 缺失时通过 getRandomValues 生成标准小写 UUIDv4', () => {
  const key = createIdempotencyKey({
    randomUUID: undefined,
    getRandomValues(bytes) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = i * 17
      return bytes
    },
  })
  assert.match(key, UUID_V4)
  assert.equal(key, '00112233-4455-4677-8899-aabbccddeeff')
})

test('crypto 完全缺失时兜底 Math.random 生成标准小写 UUIDv4', () => {
  const key = createIdempotencyKey(undefined)
  assert.match(key, UUID_V4)
})

test('优先复用 crypto.randomUUID 并规范为小写', () => {
  const key = createIdempotencyKey({
    randomUUID: () => 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
  })
  assert.equal(key, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
})

test('原封面解码兼容 JPEG、PNG 和 WebP，拒绝未知字节', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]).toString('base64')
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IEND\xaeB`\x82', 'latin1')]).toString('base64')
  const webp = Buffer.from('RIFF\x10\x00\x00\x00WEBP1234', 'latin1').toString('base64')

  assert.equal(decodeCoverDataUrl(jpeg), `data:image/jpeg;base64,${jpeg}`)
  assert.equal(decodeCoverDataUrl(png), `data:image/png;base64,${png}`)
  assert.equal(decodeCoverDataUrl(webp), `data:image/webp;base64,${webp}`)
  assert.equal(decodeCoverDataUrl(Buffer.from('not-an-image').toString('base64')), null)
})
