const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')
function evaluate(file, dependencies, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require(id) {
      if (!(id in dependencies)) throw new Error(`Unexpected dependency: ${id}`)
      return dependencies[id]
    },
    AbortController, AbortSignal, DOMException, Blob, URL, console, crypto: require('node:crypto').webcrypto,
    setTimeout, clearTimeout, setInterval, clearInterval, ...globals,
  }, { filename: file })
  return module.exports
}

// A small deterministic hook scheduler; browser device behavior is still tested manually.
function hooks() {
  let cursor = 0
  let dirty = false
  const slots = []
  const effects = []
  const changed = (a, b) => !a || !b || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]))
  const react = {
    useRef(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = { current: initial }
      return slots[i]
    },
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => {
        const next = typeof value === 'function' ? value(slots[i]) : value
        if (!Object.is(next, slots[i])) { slots[i] = next; dirty = true }
      }]
    },
    useCallback(callback, deps) {
      const i = cursor++
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { value: callback, deps }
      return slots[i].value
    },
    useEffect(callback, deps) {
      const i = cursor++
      const old = slots[i]
      if (!old || changed(old.deps, deps)) {
        slots[i] = { deps, callback, effect: true }
        effects.push(() => { old?.cleanup?.(); slots[i].cleanup = callback() })
      }
    },
  }
  return {
    react,
    render(fn) {
      let result
      let iterations = 0
      do {
        if (++iterations > 30) throw new Error('Hook render loop')
        cursor = 0; dirty = false
        result = fn()
        for (const effect of effects.splice(0)) effect()
      } while (dirty)
      return result
    },
    unmount() { for (const slot of slots) if (slot?.effect) slot.cleanup?.() },
    remountEffects() { for (const slot of slots) if (slot?.effect) slot.cleanup = slot.callback() },
  }
}

function clock() {
  let now = 1_000_000
  let serial = 0
  const timers = new Map()
  class FakeDate extends Date { static now() { return now } }
  const window = new EventTarget()
  window.confirm = () => true
  const document = new EventTarget()
  return {
    globals: { Date: FakeDate, document, window,
      setInterval: fn => { const id = ++serial; timers.set(id, fn); return id },
      clearInterval: id => timers.delete(id),
    },
    jump(ms) { now += ms },
    tick() { for (const fn of [...timers.values()]) fn() },
    timers,
  }
}
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const settle = () => new Promise(resolve => setImmediate(resolve))
module.exports = { evaluate, hooks, clock, deferred, settle, root }
