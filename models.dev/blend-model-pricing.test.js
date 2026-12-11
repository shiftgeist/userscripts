import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const script = readFileSync(new URL('./blend-model-pricing.user.js', import.meta.url), 'utf8')
const now = Date.parse('2026-12-10')

function element(tag, text = '') {
  const children = []
  const listeners = new Map()
  const attributes = new Map()
  const node = {
    tag,
    children,
    dataset: {},
    style: {},
    classList: {
      contains: name => node.className?.split(' ').includes(name) ?? false,
      add: name => {
        node.className = `${node.className ?? ''} ${name}`.trim()
      },
      remove: name => {
        node.className = node.className?.split(' ').filter(value => value !== name).join(' ')
      }
    },
    get firstChild() {
      return typeof children[0] === 'string'
        ? { set textContent(value) {
          children[0] = value
        } }
        : children[0]
    },
    get firstElementChild() {
      return children.find(child => typeof child !== 'string')
    },
    get textContent() {
      return text + children.map(child => typeof child === 'string' ? child : child.textContent).join('')
    },
    set textContent(value) {
      text = value
      children.length = 0
    },
    get cellIndex() {
      return this.parent.children.indexOf(this)
    },
    append(...nodes) {
      for (const node of nodes) {
        if (typeof node !== 'string') node.parent = this
        children.push(node)
      }
    },
    after(...nodes) {
      for (const node of nodes) node.parent = this.parent
      this.parent.children.splice(this.cellIndex + 1, 0, ...nodes)
    },
    before(node) {
      node.parent = this.parent
      this.parent.children.splice(this.cellIndex, 0, node)
    },
    remove() {
      this.parent.children.splice(this.cellIndex, 1)
    },
    cloneNode() {
      const clone = Object.assign(element(tag, text), {
        className: this.className,
        dataset: { ...this.dataset },
        hidden: this.hidden,
        title: this.title
      })
      clone.append(...children.map(child => typeof child === 'string' ? child : child.cloneNode()))
      if (this.cells) clone.cells = clone.children
      return clone
    },
    querySelector: selector => children.find(child => child.tag === selector) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
    getAttribute: name => attributes.get(name) ?? null,
    hasAttribute: name => attributes.has(name),
    addEventListener: (type, listener) => listeners.set(type, listener),
    dispatch: type => listeners.get(type)?.({ stopImmediatePropagation() {} })
  }
  return node
}

async function setup(models, pathname = '/providers/example/', { cache, time = now, onMetadataFetch } = {}) {
  const head = element('tr')
  head.append(element('th', 'Price'))
  const grid = Object.assign(element('dl'), { isConnected: true })
  const rows = models.map(({ id, price }) => {
    const row = element('tr')
    row.cells = row.children
    row.append(element('td', price === null ? '-' : `$${price} / $${price}`))
    row.querySelector = selector =>
      selector === '[data-copy-value]'
        ? { dataset: { copyValue: `example/${id}` } }
        : null
    return row
  })
  const body = { children: rows }
  for (const row of rows) row.parent = body
  const table = {
    tBodies: [{
      rows,
      append(row) {
        rows.splice(rows.indexOf(row), 1)
        rows.push(row)
      }
    }],
    querySelectorAll(selector) {
      switch (selector) {
        case '.sortable':
          return head.children.filter(header => header.classList.contains('sortable'))
        case 'thead > tr > th':
          return [...head.children]
        case 'tbody > tr > td:nth-child(1)':
          return rows.map(row => row.cells[0])
        case 'tbody > tr':
          return rows
        default:
          return []
      }
    }
  }
  const metadata = Object.fromEntries(models.map(({ id, released, name }) => [id, {
    id,
    name,
    canonical_model_id: id.includes('/') ? undefined : `example/${id}`,
    release_date: released
  }]))
  const benchmarks = models.flatMap(({ id, name, scores = [] }) =>
    scores.map(([effort, score, tps, cost, totalCost], index) => ({
      slug: index ? `${id}-${effort.toLowerCase()}` : id,
      name: effort && name ? `${name} (${effort})` : name,
      evaluations: { artificial_analysis_intelligence_index: score },
      performance: { median_output_tokens_per_second: tps },
      intelligence_index_cost: { total_cost: totalCost, cost_per_task: { total_cost: cost } }
    }))
  )
  vm.runInNewContext(script, {
    AbortSignal,
    Date: class extends Date {
      static now() {
        return time
      }
    },
    console,
    document: {
      head: element('head'),
      createElement: element,
      querySelector: selector => selector === '.table-wrap > table' ? table : grid
    },
    MutationObserver: class {
      observe() {}
    },
    fetch: async url => {
      if (url !== '/api.json') return { ok: true, json: async () => ({ models: benchmarks }) }
      onMetadataFetch?.()
      return Response.json({ example: { models: metadata } })
    },
    navigator: { locks: { request: (_, callback) => callback() } },
    Response,
    window: {
      caches: cache && { open: async () => cache },
      location: { pathname },
      localStorage: { getItem: () => null, setItem() {} }
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  return {
    sliders: pathname === '/'
      ? undefined
      : grid.children[0].children[1].children.map(control => control.children.at(-1)),
    weightLabels: () => grid.children[0].children[1].children.map(control => control.children[0].textContent),
    toggleEffort(checked) {
      const toggle = grid.children.at(-1).children[1].children[0].children[0]
      toggle.checked = checked
      toggle.dispatch('change')
    },
    header: name => head.children.find(header => header.textContent.replace(/[↑↓]/g, '') === name),
    sortBy: name => head.children.find(header => header.textContent === name).querySelector('button').dispatch('click'),
    scores: () => rows.map(row => row.cells.at(-1)),
    column: name =>
      rows.filter(row => !row.classList.contains('blend-effort-source'))
        .map(row => row.cells[head.children.findIndex(header => header.textContent.replace(/[↑↓]/g, '') === name)])
  }
}

const models = [
  { id: 'free', name: 'Free', price: 0, scores: [['Low', 20]] },
  { id: 'middle', name: 'Middle', price: 0.99, scores: [['Low', 30], ['Max', 50]] },
  { id: 'premium', name: 'Premium', price: 99.99, scores: [['Max', 60]] }
]

test('colors equal blend prices only in consecutive rows after sorting', async () => {
  const { column, sortBy } = await setup([
    { ...models[0], price: 1, released: '2026-01-01' },
    { ...models[1], price: 1, released: '2026-01-03' },
    { ...models[2], price: 2, released: '2026-01-02' },
    { id: 'later', price: 1, released: '2026-01-04' }
  ])
  const colored = () => column('Blend').map(cell => Boolean(cell.children[0]?.style.color))
  assert.deepEqual(colored(), [true, true, false, false])
  sortBy('Released')
  assert.deepEqual(colored(), [false, false, true, true])
})

test('reuses cached model metadata across page loads and refreshes it after a day', async () => {
  let stored
  let requests = 0
  const cache = {
    match: async () => stored?.clone(),
    put: async (_, response) => stored = response
  }
  const options = { cache, onMetadataFetch: () => requests++ }
  await setup(models, '/', options)
  const { scores } = await setup(models, '/', options)
  assert.equal(requests, 1)
  assert.equal(scores()[0].dataset.sort, '0.667')
  await setup(models, '/', { ...options, time: now + 86_400_000 })
  assert.equal(requests, 2)
})

test('does not guess a benchmark for the provider-specific Kimi Cyber model', async () => {
  const { column } = await setup([
    { id: 'inference.net/kimi-k3.1-pro-cyber', name: 'Kimi K3.1 Pro Cyber (Inference.net)', price: 1 },
    { id: 'kimi-k3', name: 'Kimi K3', price: 2, scores: [['Max', null], ['Low', 17]] }
  ])
  const [peak] = column('Peak Intelligence')
  assert.equal(peak.textContent, '-')
  assert.equal(column('Avg Intelligence')[0].textContent, '-')
})

test('uses the unlabeled Amazon Ergo benchmark for the provider-specific Ergo model', async () => {
  const { column } = await setup([
    { id: 'morph/ergo-1.0-abliterated', name: 'Amazon Ergo Abliterated (morph)', price: 1 },
    { id: 'amazon-ergo', name: 'Amazon Ergo', price: 2, scores: [[undefined, 38]] }
  ])
  const [peak] = column('Peak Intelligence')
  assert.equal(peak.textContent, '38*')
  assert.match(peak.title, /Fallback score from amazon-ergo/)
  assert.equal(column('Avg Intelligence')[0].textContent, '38.0*')
})

test('matches decorated model names when no exact benchmark slug exists', async () => {
  const { column } = await setup([
    { id: 'morph/ergo-custom', name: 'Amazon Ergo Abliterated (morph)', price: 1 },
    { id: 'morph/beam-custom', name: 'Beam 1.0 501B A23B (Together AI)', price: 1 },
    { id: 'morph/beam-other', name: 'Beam 2.0 501B A23B', price: 1 },
    { id: 'morph/ambiguous', name: 'Shared Name Abliterated', price: 1 },
    { id: 'amazon-ergo', name: 'Amazon Ergo', price: 2, scores: [[undefined, 38]] },
    { id: 'beam-benchmark', name: 'Beam 1.0', price: 2, scores: [['Max', 46]] },
    { id: 'shared-one', name: 'Shared Name', price: 2, scores: [['Max', 20]] },
    { id: 'shared-two', name: 'Shared Name', price: 2, scores: [['Max', 25]] }
  ])
  assert.deepEqual(column('Peak Intelligence').slice(0, 4).map(cell => cell.textContent), ['38*', '46*', '-', '-'])
})

test('matches the longest whole-token name prefix to a Reasoning benchmark', async () => {
  const { column } = await setup([
    { id: 'vendor/gemma-4-31b-it', name: 'Gemma 4 31B IT', price: 1 },
    { id: 'vendor/gemma-4-custom', name: 'Gemma 4 31B Extended Preview', price: 1 },
    { id: 'gemma-4-31b', name: 'Gemma 4 31B', price: 2, scores: [['Reasoning', 4], ['Non-reasoning', null]] },
    { id: 'gemma-4', name: 'Gemma 4', price: 2, scores: [['Reasoning', 8]] }
  ])
  assert.equal(column('Peak Intelligence')[0].textContent, '4*')
  assert.equal(column('Peak Intelligence')[1].textContent, '4*')
  assert.match(column('Peak Intelligence')[0].title, /Reasoning effort · Fallback score from gemma-4-31b/)
})

test('matches a benchmark name with a trailing snapshot date', async () => {
  const { column } = await setup([
    { id: 'vendor/flash', name: 'DeepSeek V4 Flash', price: 1 },
    { id: 'snapshot-0731', name: 'DeepSeek V4 Flash 0731', price: 2, scores: [['Max', 42]] }
  ])
  assert.equal(column('Peak Intelligence')[0].textContent, '42*')
})

test('scores peak intelligence alongside logarithmic blended cost', async () => {
  const { scores, column } = await setup(models)
  assert.equal(column('Avg Intelligence')[1].textContent, '40.0')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.667', '0.583', '0.333'])
})

test('slider changes use relative weights', async () => {
  const { sliders, scores } = await setup(models)
  assert.deepEqual(sliders.map(slider => Number(slider.value)), [0.5, 1, 0, 0.1])

  for (const [index, slider] of sliders.entries()) {
    slider.value = index === 1 ? '0.5' : '0'
    slider.dispatch('input')
  }
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['1.000', '0.500', '0.000'])
  sliders[1].value = '0'
  sliders[1].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.417', '0.333', '0.333'])
})

test('displays weights that sum to 100% without moving the sliders', async () => {
  const { sliders, weightLabels } = await setup(models)
  assert.deepEqual(weightLabels(), [
    'Intelligence weight (31.25%)',
    'Price weight (62.5%)',
    'Release weight (0%)',
    'TPS weight (6.25%)'
  ])
  sliders[0].value = '1'
  sliders[1].value = '1'
  sliders[2].value = '0.1'
  sliders[3].value = '0'
  sliders[1].dispatch('input')
  assert.deepEqual(weightLabels(), [
    'Intelligence weight (47.75%)',
    'Price weight (47.5%)',
    'Release weight (4.75%)',
    'TPS weight (0%)'
  ])
  assert.deepEqual(sliders.map(slider => Number(slider.value)), [1, 1, 0.1, 0])
})

test('effort mode preserves the active sort in both directions and hides the average', async () => {
  const { column, header, sortBy, toggleEffort } = await setup([
    { ...models[0], scores: [['Low', 20, 10.1]] },
    { ...models[1], scores: [['Low', 30, 30.2], ['Max', 50, 20.3]] }
  ])
  const tps = header('TPS')
  const average = header('Avg Intelligence')
  for (const [direction, peak, variants] of [
    ['ascending', ['10.1', '20.3'], ['10.1', '20.3', '30.2']],
    ['descending', ['20.3', '10.1'], ['30.2', '20.3', '10.1']]
  ]) {
    sortBy('TPS')
    toggleEffort(true)
    assert.equal(tps.getAttribute('aria-sort'), direction)
    assert.equal(average.hidden, true)
    assert.ok(column('Avg Intelligence').every(cell => cell.hidden))
    assert.deepEqual(column('TPS').map(cell => cell.dataset.sort), variants)
    assert.deepEqual(column('TPS').map(cell => cell.textContent), variants.map(value => String(Math.ceil(value))))
    toggleEffort(false)
    assert.equal(tps.getAttribute('aria-sort'), direction)
    assert.equal(average.hidden, false)
    assert.deepEqual(column('TPS').map(cell => cell.dataset.sort), peak)
  }
})

test('price weight combines Blend, benchmark cost per task, and total benchmark cost', async () => {
  const { sliders, scores, column, toggleEffort } = await setup([
    { ...models[0], scores: [['Low', 20, undefined, 3, 10]] },
    { ...models[1], scores: [['Max', 50, undefined, 1, 30]] },
    { ...models[2], scores: [['Max', 60]] }
  ])
  assert.deepEqual(column('Benchmark Cost / Task').map(cell => cell.textContent), ['$3.00', '$1.00', '-'])
  for (const [index, slider] of sliders.entries()) slider.value = index === 1 ? '1' : '0'
  sliders[1].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.650', '0.425', '0.000'])
  toggleEffort(true)
  assert.deepEqual(column('Score').map(cell => cell.dataset.sort), ['0.650', '0.425', '0.000'])
})

test('marks the Pareto frontier, including exact ties but excluding dominated and unscored models', async () => {
  const { scores } = await setup([
    ...models,
    { ...models[1], id: 'tie' },
    { ...models[1], id: 'dominated', price: 2 },
    { ...models[2], id: 'unpriced', price: null },
    { id: 'unbenchmarked', price: 1 }
  ])
  assert.deepEqual(scores().map(cell => cell.textContent.includes('◆')), [true, true, true, true, false, false, false])
  assert.deepEqual(scores().slice(-2).map(cell => cell.textContent), ['-', '-'])
  assert.equal(scores()[5].dataset.sort, '')
  assert.equal(scores()[6].dataset.sort, '')
})

test('halves recency every 180 days when release is the only weighted metric', async () => {
  const { sliders, scores } = await setup([
    { ...models[1], id: 'new', released: '2026-12-10' },
    { ...models[1], id: 'half-life', released: '2026-06-13' },
    { ...models[1], id: 'two-half-lives', released: '2025-12-15' },
    { ...models[1], id: 'missing-date' }
  ])
  for (const [index, slider] of sliders.entries()) slider.value = index === 2 ? '1' : '0'
  sliders[2].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['1.000', '0.500', '0.250', '0.000'])
})
