import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const clientPath = fileURLToPath(new URL('../client.js', import.meta.url))

test('client module registers a sidebar entry and a main panel', async () => {
  const code = await readFile(clientPath, 'utf8')
  let definition = null
  const fakeWindow = { __ModuleLoader__: { load(value) { definition = value } } }
  // The bundle is a browser script; a bare window is all it touches at load time.
  new Function('window', code)(fakeWindow)
  assert.equal(definition.id, '@local/dsh-mail')

  const registered = []
  const React = {
    createElement() { return null },
    Fragment: Symbol('Fragment'),
    useCallback(fn) { return fn },
    useEffect() {},
    useRef(value) { return { current: value } },
    useState(value) { return [value, () => {}] },
  }
  const module = definition.factory((id) => {
    if (id === 'react') return React
    throw new Error(`unexpected require: ${id}`)
  })

  const ctx = {
    slots: {
      inject(name, callback) { callback() },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  module.apply(ctx)

  assert.equal(module.inject.includes('slots'), true)
  assert.equal(registered.length, 2)
  assert.deepEqual(registered[0].options, { name: 'sidebar.panellist', id: 'mail', order: 10, label: '邮件' })
  assert.equal(typeof registered[0].component, 'function')
  assert.deepEqual(registered[1].options, { name: 'main', key: 'mail' })
  assert.equal(typeof registered[1].component, 'function')
})
