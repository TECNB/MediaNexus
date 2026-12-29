import assert from 'node:assert/strict'
import test from 'node:test'

import { decodeOnlineCoverDataUrl, formatOnlineQuality, formatOnlineStatus } from '../src/pages/books/manga/online-helpers.ts'

test('在线漫画封面解码生成正确 data URI 并拒绝无效数据', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]).toString('base64')
  const jpegTrailing = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9, 0x00]).toString('base64')
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IEND\xaeB`\x82', 'latin1')]).toString('base64')
  const webp = Buffer.from('RIFF\x10\x00\x00\x00WEBP1234', 'latin1').toString('base64')

  assert.equal(decodeOnlineCoverDataUrl(jpeg, 'image/jpeg'), `data:image/jpeg;base64,${jpeg}`)
  assert.equal(decodeOnlineCoverDataUrl(jpegTrailing, 'image/jpeg'), `data:image/jpeg;base64,${jpegTrailing}`)
  assert.equal(decodeOnlineCoverDataUrl(png, 'image/png'), `data:image/png;base64,${png}`)
  assert.equal(decodeOnlineCoverDataUrl(webp, 'image/webp'), `data:image/webp;base64,${webp}`)
  assert.equal(decodeOnlineCoverDataUrl(Buffer.from('<html>bad</html>').toString('base64'), 'image/jpeg'), null)
  assert.equal(decodeOnlineCoverDataUrl(jpegTrailing, 'image/svg+xml'), null)
})

test('在线漫画画质格式化与降级文案正确', () => {
  assert.equal(
    formatOnlineQuality({
      qualityAvailable: true,
      sampleWidth: 1080,
      sampleHeight: 1536,
      sampleBytes: 147456,
      sampleFormat: 'JPEG',
      qualityNote: null,
    }),
    '1080×1536 · 144 KB/页 · JPEG',
  )

  assert.equal(
    formatOnlineQuality({
      qualityAvailable: true,
      sampleWidth: 1600,
      sampleHeight: 2400,
      sampleBytes: 1572864,
      sampleFormat: 'webp',
      qualityNote: null,
    }),
    '1600×2400 · 1.50 MB/页 · WEBP',
  )

  assert.equal(
    formatOnlineQuality({
      qualityAvailable: false,
      sampleWidth: null,
      sampleHeight: null,
      sampleBytes: null,
      sampleFormat: null,
      qualityNote: '暂未获取到清晰度信息，仍可直接订阅',
    }),
    '暂未获取到清晰度信息，仍可直接订阅',
  )

  assert.equal(
    formatOnlineQuality({
      qualityAvailable: false,
      sampleWidth: null,
      sampleHeight: null,
      sampleBytes: null,
      sampleFormat: null,
      qualityNote: null,
    }),
    '清晰度暂未获取到，不影响直接订阅',
  )
})

test('在线漫画连载状态文案映射正确', () => {
  assert.equal(formatOnlineStatus('ONGOING'), '连载中')
  assert.equal(formatOnlineStatus('COMPLETED'), '已完结')
  assert.equal(formatOnlineStatus('HIATUS'), '休刊')
  assert.equal(formatOnlineStatus(''), '未知')
})
