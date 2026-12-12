import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_TRANSLATE_CHARS, detectTarget, translateText } from '../src/host/translate.js'

function fakeContext(options = {}) {
  const { chunks, providers = [], models = [] } = options
  const selection = 'selection' in options ? options.selection : { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  const calls = []
  return {
    calls,
    ctx: {
      get(name) {
        if (name === 'agentDefaultModel' && selection) return { currentSelection: () => selection }
        return undefined
      },
      llm: {
        listProviders: () => providers,
        listModels: async (id) => models,
        stream(options) {
          calls.push(options)
          return (async function* () {
            for (const chunk of chunks) yield chunk
          })()
        },
      },
    },
  }
}

test('detects the target language from the body', () => {
  assert.equal(detectTarget('Hello there', undefined), 'zh')
  assert.equal(detectTarget('你好，世界', undefined), 'en')
  assert.equal(detectTarget('你好', 'zh'), 'zh')
  assert.equal(detectTarget('Hello', 'en'), 'en')
})

test('translates through the default DSH model and cleans the result', async () => {
  const { ctx, calls } = fakeContext({
    chunks: [
      { type: 'text-delta', text: '```markdown\n<mail>你好，' },
      { type: 'text-delta', text: '世界</mail>\n```' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const result = await translateText(ctx, { text: 'Hello, world' })
  assert.equal(result.text, '你好，世界')
  assert.equal(result.target, 'zh')
  assert.equal(result.provider, 'deepseek-official')
  assert.equal(result.model, 'deepseek-v4-flash')
  assert.equal(result.truncated, false)
  assert.equal(result.sourceChars, 12)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'deepseek-official')
  assert.equal(calls[0].model, 'deepseek-v4-flash')
  assert.equal(calls[0].temperature, 0)
  assert.match(calls[0].system, /Simplified Chinese/)
  assert.deepEqual(calls[0].messages[0].content, [{ type: 'text', text: '<mail>\nHello, world\n</mail>' }])
})

test('translates Chinese mail into English', async () => {
  const { ctx, calls } = fakeContext({ chunks: [{ type: 'text-delta', text: 'Hello' }, { type: 'finish', reason: { kind: 'stop' } }] })
  const result = await translateText(ctx, { text: '你好' })
  assert.equal(result.target, 'en')
  assert.match(calls[0].system, /English/)
})

test('falls back to the first available provider and model', async () => {
  const { ctx, calls } = fakeContext({
    selection: undefined,
    providers: [{ id: 'p1' }, { id: 'p2' }],
    models: [{ id: 'm1' }],
    chunks: [{ type: 'text-delta', text: 'ok' }, { type: 'finish', reason: { kind: 'stop' } }],
  })
  const result = await translateText(ctx, { text: 'Hello' })
  assert.equal(result.provider, 'p1')
  assert.equal(result.model, 'm1')
  assert.equal(calls[0].provider, 'p1')
})

test('rejects empty text', async () => {
  const { ctx } = fakeContext()
  await assert.rejects(translateText(ctx, { text: '   ' }), (error) => error.code === 'empty_text' && error.status === 400)
})

test('rejects oversized text', async () => {
  const { ctx } = fakeContext()
  await assert.rejects(
    translateText(ctx, { text: 'a'.repeat(MAX_TRANSLATE_CHARS + 1) }),
    (error) => error.code === 'text_too_long' && error.status === 413,
  )
})

test('reports a missing model', async () => {
  const { ctx } = fakeContext({ selection: undefined })
  await assert.rejects(translateText(ctx, { text: 'Hello' }), (error) => error.code === 'no_model' && error.status === 503)
})

test('maps an interrupted stream to a failure', async () => {
  const { ctx } = fakeContext({ chunks: [{ type: 'finish', reason: { kind: 'error' } }] })
  await assert.rejects(translateText(ctx, { text: 'Hello' }), (error) => error.code === 'translation_failed' && error.status === 502)
})

test('marks a max-token result as truncated', async () => {
  const { ctx } = fakeContext({
    chunks: [{ type: 'text-delta', text: '部分译文' }, { type: 'finish', reason: { kind: 'max-tokens' } }],
  })
  const result = await translateText(ctx, { text: 'A long mail' })
  assert.equal(result.truncated, true)
  assert.equal(result.text, '部分译文')
})
