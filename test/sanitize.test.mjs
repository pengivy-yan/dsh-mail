import assert from 'node:assert/strict'
import { test } from 'node:test'
import { htmlToText, sanitizeHtml } from '../src/host/sanitize.js'

test('drops scripts, event handlers and remote resources', () => {
  const html = '<div onclick="steal()">hi<script>alert(1)</script><img src="https://evil.test/p.png"><iframe src="https://evil.test"></iframe></div>'
  const out = sanitizeHtml(html)
  assert.equal(out.includes('<script'), false)
  assert.equal(out.includes('onclick'), false)
  assert.equal(out.includes('evil.test'), false)
  assert.equal(out.includes('<iframe'), false)
})

test('keeps inline data images and safe links', () => {
  const html = '<img src="data:image/png;base64,AA"><a href="mailto:a@b.co">mail</a><a href="https://evil.test">x</a>'
  const out = sanitizeHtml(html)
  assert.equal(out.includes('src="data:image/png;base64,AA"'), true)
  assert.equal(out.includes('href="mailto:a@b.co"'), true)
  assert.equal(out.includes('href="https://evil.test"'), false)
})

test('empty html becomes null', () => {
  assert.equal(sanitizeHtml(''), null)
  assert.equal(sanitizeHtml(undefined), null)
})

test('htmlToText keeps readable text', () => {
  const text = htmlToText('<p>第一段</p><p>第二段 &amp; more</p>')
  assert.match(text, /第一段/)
  assert.match(text, /第二段 & more/)
})
