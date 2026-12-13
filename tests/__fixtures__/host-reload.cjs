// Node 的 ESM/CJS 缓存仅在此独立测试进程中清理，模拟宿主依赖图重载。
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { createRequire } = require('node:module')
const { realpathSync } = require('node:fs')

const root = realpathSync(process.argv[2])
const entry = pathToFileURL(path.join(root, 'plugin/index.mjs')).href
const entryRequire = createRequire(entry)
const loader = require('internal/modules/esm/loader').getOrInitializeCascadedLoader()
const initialEsm = new Set(Map.prototype.keys.call(loader.loadCache))
const initialCjs = new Set(Object.keys(require.cache))

async function verify() {
  const plugin = await import(entry)
  assert.equal(plugin.name, 'dsh-ppt-maker')
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(plugin.inject.includes('webServer'))
  const { NativeToolRegistry } = await import('@deepseek-ai/dsh-tools/pipeline')
  const tools = new NativeToolRegistry()
  const agent = { session: { id: 'reload-test', requestHeader: () => undefined } }
  const events = new Map()
  const disposers = []
  const warnings = []
  plugin.apply({
    tools,
    agents: { list: () => [agent], get: () => agent },
    sessions: { get: () => ({ header: { cwd: root } }) },
    skills: { register() { return () => {} } },
    webServer: { register() { return () => {} } },
    logger: { warn: message => warnings.push(message), info() {} },
    on(event, callback) {
      const list = events.get(event) ?? []
      list.push(callback)
      events.set(event, list)
      return () => {}
    },
    effect(fn) { const off = fn(); if (typeof off === 'function') disposers.push(off); return off },
  })
  try {
    for (const fn of events.get('tools/result') ?? []) {
      fn({ agent, name: 'skill', arguments: { name: 'ppt-maker' } }, { isError: false })
    }
    assert.equal(tools.getAll(agent).length, 12)
    const themes = await tools.get('ppt_themes', agent).execute({}, { agent })
    assert.equal(themes.ok, true)
    assert.equal(themes.themes.length, 30)
    // 纯 CJS 的子集化依赖使用自己的 WASM 资源路径。
    const subset = entryRequire('subset-font')
    assert.equal(typeof subset, 'function')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(warnings, [])
  } finally {
    for (const off of disposers.reverse()) off()
    assert.equal(tools.getAll().length, 0)
  }
}

;(async () => {
  for (let cycle = 0; cycle < 5; cycle++) {
    await verify()
    console.log(`reload ${cycle + 1}: tools=12 themes=30 PASS`)
    for (const url of [...Map.prototype.keys.call(loader.loadCache)]) {
      if (!initialEsm.has(url)) Map.prototype.delete.call(loader.loadCache, url)
    }
    for (const file of Object.keys(require.cache)) {
      if (!initialCjs.has(file)) delete require.cache[file]
    }
  }
})().catch(error => { console.error(error.stack); process.exitCode = 1 })
