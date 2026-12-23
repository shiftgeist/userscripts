import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

type Score = [effort: string | undefined, score: number | null, tps?: number, cost?: number]

type Model = {
  id: string
  name?: string
  price: number | null
  released?: string
  scores?: Score[]
  href?: string
  copyValue?: string | null
  copySource?: string
}

type MetadataCache = {
  match: () => Promise<Response | undefined>
  put: (key: string, response: Response) => Promise<void>
}

type SetupOptions = {
  cache?: MetadataCache
  time?: number
  onMetadataFetch?: () => void
  feed?: unknown
  arena?: Record<string, unknown[]>
  archive?: unknown
  archiveStatus?: number
  localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void }
}

const script = readFileSync(new URL('./blend-model-pricing.user.js', import.meta.url), 'utf8')
const now = Date.parse('2026-12-10')

function element(tag: string, text = ''): any {
  const children: any[] = []
  const listeners = new Map<string, (event: { stopImmediatePropagation(): void }) => void>()
  const attributes = new Map<string, string>()
  const node: any = {
    tag,
    children,
    dataset: {},
    style: {},
    classList: {
      contains: (name: string) => node.className?.split(' ').includes(name) ?? false,
      add: (name: string) => {
        node.className = `${node.className ?? ''} ${name}`.trim()
      },
      remove: (name: string) => {
        node.className = node.className?.split(' ').filter((value: string) => value !== name).join(' ')
      }
    },
    get firstChild() {
      return typeof children[0] === 'string'
        ? { set textContent(value: string) {
          children[0] = value
        } }
        : children[0]
    },
    get firstElementChild() {
      return children.find(child => typeof child !== 'string')
    },
    get textContent(): string {
      return text + children.map(child => typeof child === 'string' ? child : child.textContent).join('')
    },
    set textContent(value: string) {
      text = value
      children.length = 0
    },
    get cellIndex() {
      return this.parent.children.indexOf(this)
    },
    append(...nodes: any[]) {
      for (const node of nodes) {
        if (typeof node !== 'string') node.parent = this
        children.push(node)
      }
    },
    replaceChildren(...nodes: any[]) {
      text = ''
      children.length = 0
      this.append(...nodes)
    },
    after(...nodes: any[]) {
      for (const node of nodes) node.parent = this.parent
      this.parent.children.splice(this.cellIndex + 1, 0, ...nodes)
    },
    before(node: any) {
      node.parent = this.parent
      this.parent.children.splice(this.cellIndex, 0, node)
    },
    remove() {
      this.parent.children.splice(this.cellIndex, 1)
    },
    cloneNode(): any {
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
    querySelector: (selector: string) => children.find(child => child.tag === selector) ?? null,
    querySelectorAll: (selector: string): any[] =>
      children.flatMap(child =>
        typeof child === 'string'
          ? []
          : [...(child.tag === selector ? [child] : []), ...child.querySelectorAll(selector)]
      ),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
    getAttribute: (name: string) => attributes.get(name) ?? null,
    hasAttribute: (name: string) => attributes.has(name),
    addEventListener: (type: string, listener: (event: { stopImmediatePropagation(): void }) => void) =>
      listeners.set(type, listener),
    dispatch: (type: string) => listeners.get(type)?.({ stopImmediatePropagation() {} })
  }
  return node
}

async function setup(
  models: Model[],
  pathname = '/providers/example/',
  { cache, time = now, onMetadataFetch, feed, arena = {}, archive, archiveStatus = 200, localStorage }: SetupOptions =
    {}
) {
  const head = element('tr')
  head.append(element('th', 'Price'))
  const grid: any = Object.assign(element('dl'), { isConnected: true })
  const section = element('section')
  const tableWrap = element('div')
  section.append(tableWrap)
  const rows: any[] = models.map(({ id, price, href, copyValue, copySource }) => {
    const row = element('tr')
    row.cells = row.children
    row.append(element('td', price === null ? '-' : `$${price} / $${price}`))
    row.querySelector = (selector: string) => {
      if (selector === '[data-copy-value]') {
        if (copyValue === null) return null
        return { dataset: { copyValue: copyValue ?? `example/${id}` } }
      }
      if (selector === '.copy-source' && copySource !== undefined) {
        return { textContent: copySource }
      }
      if (selector === 'a[href^="/models/"]' && href !== undefined) {
        return { getAttribute: (name: string) => name === 'href' ? href : null, textContent: id }
      }
      return null
    }
    return row
  })
  const body = { children: rows }
  for (const row of rows) row.parent = body
  const table = {
    parentElement: tableWrap,
    classList: { toggle() {} },
    tBodies: [{
      rows,
      append(row: any) {
        rows.splice(rows.indexOf(row), 1)
        rows.push(row)
      }
    }],
    querySelectorAll(selector: string) {
      switch (selector) {
        case '.sortable':
          return head.children.filter((header: any) => header.classList.contains('sortable'))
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
    scores.map(([effort, score, tps, cost], index) => ({
      slug: index ? `${id}-${effort?.toLowerCase()}` : id,
      name: effort && name ? `${name} (${effort})` : name,
      score,
      tps,
      cost
    }))
  )
  const mutationCallbacks: { target: any; callback: () => void }[] = []
  vm.runInNewContext(script, {
    AbortSignal,
    URL,
    Date: class extends Date {
      static now() {
        return time
      }
    },
    console,
    document: {
      head: element('head'),
      createElement: element,
      querySelector: (selector: string) => selector === '.table-wrap > table' ? table : grid
    },
    MutationObserver: class {
      callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
      }
      observe(target: any) {
        mutationCallbacks.push({ target, callback: this.callback })
      }
    },
    fetch: async (url: string) => {
      const json = (body: unknown) => ({ ok: true, json: async () => body })
      if (url.endsWith('/score-archive/arena.json')) {
        if (archiveStatus !== 200) return { ok: false, status: archiveStatus }
        return json(archive ?? { boards: {} })
      }
      if (url.endsWith('/latest.json')) return json({ date: '2026-12-10' })
      if (url.includes('/data/') && !url.includes('/data-aa/') && url.endsWith('.json')) {
        return json({ models: arena[url.split('/').at(-1)!.replace(/\.json$/, '')] ?? [] })
      }
      if (url.endsWith('/llms.json')) {
        return json({
          models: benchmarks.map(({ name, cost }) => ({ name,
            intelligence_index_cost: { cost_per_task: { total_cost: cost } } })
          )
        })
      }
      if (url.includes('/data-aa/') && url.endsWith('.json')) {
        return json(feed ?? {
          models: benchmarks.map(({ slug, name, score, tps }) => ({ model: slug, name_full: name, index: score,
            speed: tps })
          )
        })
      }
      if (url !== '/api.json') return json({ models: [] })
      onMetadataFetch?.()
      return Response.json({ example: { models: metadata } })
    },
    navigator: { locks: { request: (_: string, callback: () => void) => callback() } },
    Response,
    window: {
      caches: cache && { open: async () => cache },
      location: { pathname, href: `https://models.dev${pathname}` },
      localStorage: localStorage ?? { getItem: () => null, setItem() {} }
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  const findById = (node: any, id: string): any =>
    node.id === id
      ? node
      : node.children.map((child: any) => typeof child === 'string' ? undefined : findById(child, id)).find(Boolean)
  const weightControls = () =>
    grid.children[0].children[1].children
      .filter((control: any) => control.children.at(-1)?.id !== 'blend-price-cap')
  const visibleRows = () =>
    rows.filter(row =>
      !row.hidden && !row.classList.contains('blend-effort-source') && !row.classList.contains('blend-highlight-hidden')
    )
  return {
    grid,
    section,
    rows,
    visibleRows,
    notifyHiddenChange(target: any) {
      mutationCallbacks.filter(entry => entry.target === target).forEach(entry => entry.callback())
    },
    priceCap: () => findById(grid, 'blend-price-cap'),
    highlightInput: () => findById(grid, 'blend-highlight-models'),
    onlyHighlightedToggle: () => findById(grid, 'blend-only-highlighted'),
    setHighlightIds(value: string) {
      const input = findById(grid, 'blend-highlight-models')
      input.value = value
      input.dispatch('input')
    },
    toggleOnlyHighlighted(checked: boolean) {
      const toggle = findById(grid, 'blend-only-highlighted')
      toggle.checked = checked
      toggle.dispatch('change')
    },
    weightOrder: () => grid.children[0].children[1].children.map((control: any) => control.children.at(-1)?.id),
    capLabel: () =>
      grid.children[0].children[1].children
        .find((control: any) => control.children.at(-1)?.id === 'blend-price-cap').children[0].textContent,
    sliders: pathname === '/'
      ? undefined
      : weightControls().map((control: any) => control.children.at(-1)),
    weightLabels: () => weightControls().map((control: any) => control.children[0].textContent),
    toggleEffort(checked: boolean) {
      const findCheckbox = (node: any): any =>
        node.type === 'checkbox'
          ? node
          : node.children.map((child: any) => typeof child === 'string' ? undefined : findCheckbox(child)).find(Boolean)
      const toggle = findCheckbox(grid)
      toggle.checked = checked
      toggle.dispatch('change')
    },
    effortOptions() {
      const findOptions = (node: any): any =>
        node.classList?.contains('blend-effort-options')
          ? node
          : node.children.map((child: any) => typeof child === 'string' ? undefined : findOptions(child)).find(Boolean)
      return findOptions(grid)
    },
    toggleEffortOption(effort: string, checked: boolean) {
      const findCheckbox = (node: any): any =>
        node.type === 'checkbox' && node.dataset?.effort === effort
          ? node
          : node.children.map((child: any) => typeof child === 'string' ? undefined : findCheckbox(child)).find(Boolean)
      const checkbox = findCheckbox(grid)
      checkbox.checked = checked
      checkbox.dispatch('change')
    },
    header: (name: string) => head.children.find((header: any) => header.textContent.replace(/[↑↓]/g, '') === name),
    sortBy: (name: string) =>
      head.children.find((header: any) => header.textContent === name).querySelector('button').dispatch('click'),
    scores: (): any[] => rows.map(row => row.cells.at(-1)),
    column: (name: string): any[] =>
      rows.filter(row => !row.classList.contains('blend-effort-source'))
        .map(row =>
          row.cells[head.children.findIndex((header: any) => header.textContent.replace(/[↑↓]/g, '') === name)]
        )
  }
}

const feed: unknown = JSON.parse(readFileSync(new URL('./fixtures/llm.json', import.meta.url), 'utf8'))

const models: Model[] = [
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
  let stored: Response | undefined
  let requests = 0
  const cache: MetadataCache = {
    match: async () => stored?.clone(),
    put: async (_, response) => {
      stored = response
    }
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
  assert.equal(column('Intelligence')[0].textContent, '-')
})

test('uses the unlabeled Amazon Ergo benchmark for the provider-specific Ergo model', async () => {
  const { column } = await setup([
    { id: 'morph/ergo-1.0-abliterated', name: 'Amazon Ergo Abliterated (morph)', price: 1 },
    { id: 'amazon-ergo', name: 'Amazon Ergo', price: 2, scores: [[undefined, 38]] }
  ])
  const [peak] = column('Peak Intelligence')
  assert.equal(peak.textContent, '38*')
  assert.match(peak.title, /Fallback score from amazon-ergo/)
  assert.equal(column('Intelligence')[0].textContent, '38.0*')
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

test('scores average intelligence alongside logarithmic blended cost', async () => {
  const { scores, column } = await setup(models)
  assert.equal(column('Intelligence')[1].textContent, '40.0')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.667', '0.500', '0.333'])
})

test('scores the average across efforts by default and each effort alone in effort view', async () => {
  const { column, toggleEffort } = await setup([
    { id: 'x', name: 'X', price: 1, scores: [['Low', 20], ['Max', 60]] },
    { id: 'y', name: 'Y', price: 1, scores: [['Max', 50]] },
    { id: 'z', name: 'Z', price: 1, scores: [['Max', 30]] }
  ])
  assert.deepEqual(column('Score').map(cell => cell.dataset.sort).sort(), ['0.667', '0.833', '1.000'])
  toggleEffort(true)
  assert.deepEqual(column('Score').map(cell => cell.dataset.sort).sort(), ['0.667', '0.750', '0.917', '1.000'])
})

test('shows Intelligence, then Peak Intelligence, then Intelligence per $', async () => {
  const { header } = await setup(models)
  assert.equal(header('Peak Intelligence').cellIndex, header('Intelligence').cellIndex + 1)
  assert.equal(header('Intelligence per $').cellIndex, header('Peak Intelligence').cellIndex + 1)
})

test('max blend price slider sits directly below the price weight', async () => {
  const { weightOrder } = await setup(models)
  assert.deepEqual(weightOrder(), [
    'blend-intelligence-weight',
    'blend-price-penalty',
    'blend-price-cap',
    'blend-release-weight',
    'blend-tps-weight'
  ])
})

test('slider changes use relative weights', async () => {
  const { sliders, scores } = await setup(models)
  assert.deepEqual(sliders.map((slider: any) => Number(slider.value)), [0.5, 1, 0, 0.1])

  for (const [index, slider] of sliders.entries()) {
    slider.value = index === 1 ? '0.5' : '0'
    slider.dispatch('input')
  }
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['1.000', '0.500', '0.000'])
  sliders[1].value = '0'
  sliders[1].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.333', '0.333', '0.333'])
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
  assert.deepEqual(sliders.map((slider: any) => Number(slider.value)), [1, 1, 0.1, 0])
})

test('effort mode preserves the active sort in both directions and hides the average', async () => {
  const { column, header, sortBy, toggleEffort } = await setup([
    { ...models[0], scores: [['Low', 20, 10.1]] },
    { ...models[1], scores: [['Low', 30, 30.2], ['Max', 50, 20.3]] }
  ])
  const tps = header('TPS')
  const average = header('Intelligence')
  const directions: [string, string[], string[]][] = [
    ['ascending', ['10.1', '20.3'], ['10.1', '20.3', '30.2']],
    ['descending', ['20.3', '10.1'], ['30.2', '20.3', '10.1']]
  ]
  for (const [direction, peak, variants] of directions) {
    sortBy('TPS')
    toggleEffort(true)
    assert.equal(tps.getAttribute('aria-sort'), direction)
    assert.equal(average.hidden, true)
    assert.ok(column('Intelligence').every(cell => cell.hidden))
    assert.deepEqual(column('TPS').map(cell => cell.dataset.sort), variants)
    assert.deepEqual(column('TPS').map(cell => cell.textContent), variants.map(value =>
      String(Math.ceil(Number(value)))
    ))
    toggleEffort(false)
    assert.equal(tps.getAttribute('aria-sort'), direction)
    assert.equal(average.hidden, false)
    assert.deepEqual(column('TPS').map(cell => cell.dataset.sort), peak)
  }
})

test('price weight combines Blend and benchmark cost per task', async () => {
  const { sliders, scores, column, toggleEffort } = await setup([
    { ...models[0], scores: [['Low', 20, undefined, 3]] },
    { ...models[1], scores: [['Max', 50, undefined, 1]] },
    { ...models[2], scores: [['Max', 60]] }
  ])
  assert.deepEqual(column('Benchmark Cost / Task').map(cell => cell.textContent), ['$3.00', '$1.00', '-'])
  for (const [index, slider] of sliders.entries()) slider.value = index === 1 ? '1' : '0'
  sliders[1].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.850', '0.300', '0.000'])
  toggleEffort(true)
  assert.deepEqual(column('Score').map(cell => cell.dataset.sort), ['0.850', '0.300', '0.000'])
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
  ], '/providers/example/', { time: Date.parse('2026-12-10') })
  for (const [index, slider] of sliders.entries()) slider.value = index === 2 ? '1' : '0'
  sliders[2].dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['1.000', '0.500', '0.250', '0.000'])
})

test('resolves newer GPT, Gemini, and Claude models against the real feed', async () => {
  const cases: [ModelId: string, PeakScore: string][] = [
    ['claude-fable-5.1', '50'],
    ['claude-fable-5.2', '65'],
    ['claude-haiku-5.5', '37'],
    ['claude-opus-5.5', '59'],
    ['claude-sonnet-5.5', '55'],
    ['gemini-3.8-flash', '31'],
    ['gemini-4-argon', '51'],
    ['gemini-4-carbon', '60'],
    ['gemini-4-hydrogen', '54'],
    ['gemini-4-neon', '62'],
    ['gpt-6-astra', '57'],
    ['gpt-6-luna', '28'],
    ['gpt-6-sol', '44'],
    ['gpt-6.1-sol', '55'],
    ['gpt-6.1-terra', '51'],
    ['gpt-6.2-astra', '62'],
    ['gpt-6.2-sol', '57'],
    ['gpt-6.3-astra', '64']
  ]
  const { column } = await setup(cases.map(([id]) => ({ id, name: id, price: 1 })), '/providers/example/', { feed })
  assert.deepEqual(column('Peak Intelligence').map(cell => cell.textContent), cases.map(([, score]) => score))
})

test('falls back to the nearest older real Claude Fable revision for a missing minor version', async () => {
  const { column } = await setup([
    { id: 'claude-fable-5.3', name: 'Claude Fable 5.3', price: 1 }
  ], '/providers/example/', { feed })
  const [fallback] = column('Peak Intelligence')
  assert.equal(fallback.textContent, '65*')
  assert.match(fallback.title, /Fallback score from claude-fable-5-2/)
})

test("shows the highest Code Arena rating across a model's effort variants", async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] },
    { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', price: 1 }
  ], '/providers/example/', {
    arena: { webdev: [
      { model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1951.3, ci: 21.8 },
      { model: 'gpt-6-3-astra-high', model_display: 'GPT-6.3 Astra (High)', score: 1900.1, ci: 5 }
    ] }
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1951', '-'])
})

test('intelligence weight averages Intelligence Index and Code Arena, scaled across scored models', async () => {
  const { sliders, scores } = await setup([
    { id: 'a', name: 'A', price: 1, scores: [['Max', 40]] },
    { id: 'b', name: 'B', price: 1, scores: [['Max', 60]] },
    { id: 'c', name: 'C', price: 1, scores: [['Max', 45]] }
  ], '/providers/example/', {
    arena: { webdev: [
      { model: 'a-max', model_display: 'A (Max)', score: 1800, ci: 5 },
      { model: 'b-max', model_display: 'B (Max)', score: 1750, ci: 5 },
      { model: 'c-max', model_display: 'C (Max)', score: 1700, ci: 5 }
    ] }
  })
  for (const [index, slider] of sliders.entries()) {
    slider.value = index === 0 ? '1' : '0'
    slider.dispatch('input')
  }
  assert.deepEqual(scores().map(cell => cell.dataset.sort), ['0.750', '0.500', '0.125'])
})

test('intelligence per dollar averages Intelligence Index with the arena average across boards on the index scale', async () => {
  const { column } = await setup([
    { id: 'a', name: 'A', price: 1, scores: [['Max', 40]] },
    { id: 'b', name: 'B', price: 1, scores: [['Max', 60]] },
    { id: 'c', name: 'C', price: 1, scores: [['Max', 45]] }
  ], '/providers/example/', {
    arena: {
      webdev: [
        { model: 'a-max', model_display: 'A (Max)', score: 1800, ci: 5 },
        { model: 'b-max', model_display: 'B (Max)', score: 1750, ci: 5 },
        { model: 'c-max', model_display: 'C (Max)', score: 1700, ci: 5 }
      ],
      text: [
        { model: 'a-max', model_display: 'A (Max)', score: 1600, ci: 5 },
        { model: 'b-max', model_display: 'B (Max)', score: 1800, ci: 5 },
        { model: 'c-max', model_display: 'C (Max)', score: 1600, ci: 5 }
      ]
    }
  })
  assert.deepEqual(column('Intelligence per $').map(cell => cell.textContent), ['44.0', '60.0', '42.5'])
})

test('intelligence per dollar uses the Arena index for models without an Intelligence Index', async () => {
  const { column, scores } = await setup([
    { id: 'a', name: 'A', price: 1, scores: [['Max', 40]] },
    { id: 'b', name: 'B', price: 1, scores: [['Max', 60]] },
    { id: 'c', name: 'C', price: 2 }
  ], '/providers/example/', {
    arena: { webdev: [
      { model: 'a-max', model_display: 'A (Max)', score: 1800, ci: 5 },
      { model: 'b-max', model_display: 'B (Max)', score: 1700, ci: 5 },
      { model: 'c-max', model_display: 'C (Max)', score: 1750, ci: 5 }
    ] }
  })
  assert.deepEqual(column('Intelligence per $').map(cell => cell.textContent), ['50.0', '50.0', '25.0*'])
  assert.notEqual(scores()[2].dataset.sort, '')
  assert.match(scores()[2].textContent, /\*/)
})

test('intelligence per dollar uses average across efforts by default and each effort alone in effort view', async () => {
  const { column, toggleEffort } = await setup([
    { id: 'x', name: 'X', price: 2, scores: [['Low', 20], ['Max', 60]] }
  ])
  assert.deepEqual(column('Intelligence per $').map(cell => cell.textContent), ['20.0'])
  toggleEffort(true)
  assert.deepEqual(column('Intelligence per $').map(cell => cell.textContent).sort(), ['10.0', '30.0'])
})

test('arena column averages the Code, Text and Agent Capability ratings that exist for each model', async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] },
    { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', price: 1 }
  ], '/providers/example/', {
    arena: {
      webdev: [{ model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1951.3, ci: 21.8 }],
      text: [{ model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1510.4, ci: 6 }],
      'agent-capability': [
        { model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1430.7, ci: null },
        { model: 'gemini-4-carbon-high', model_display: 'Gemini 4 Carbon (High)', score: 1400.4, ci: null }
      ]
    }
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1631', '1400'])
})

test('shows archived Arena scores for models absent from the latest boards', async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] },
    { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', price: 1 }
  ], '/providers/example/', {
    archive: {
      boards: { webdev: { 'gpt-6-3-astra-max': { score: 1951.3, ci_lower: 1930, ci_upper: 1973, votes: 5, rank: 3 } } }
    }
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1951', '-'])
})

test('prefers live Arena scores over archived scores for the same board', async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] }
  ], '/providers/example/', {
    arena: { webdev: [{ model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1951.3, ci: 21.8 }] },
    archive: {
      boards: { webdev: { 'gpt-6-3-astra-max': { score: 1000, ci_lower: 990, ci_upper: 1010, votes: 5, rank: 9 } } }
    }
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1951'])
})

test('averages archived boards with live boards for the same model', async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] }
  ], '/providers/example/', {
    arena: { webdev: [{ model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1951.3, ci: 21.8 }] },
    archive: {
      boards: { text: { 'gpt-6-3-astra-max': { score: 1510.6, ci_lower: 1500, ci_upper: 1521, votes: 9, rank: 4 } } }
    }
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1731'])
})

test('keeps live Arena scores when the archive is missing (404)', async () => {
  const { column } = await setup([
    { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', price: 1, scores: [['Max', 64]] }
  ], '/providers/example/', {
    arena: { webdev: [{ model: 'gpt-6-3-astra-max', model_display: 'GPT-6.3 Astra (Max)', score: 1951.3, ci: 21.8 }] },
    archiveStatus: 404
  })
  assert.deepEqual(column('Arena Elo').map(cell => cell.textContent), ['1951'])
})

test('max blend price cap compares Blend price alone and leaves cost per task to the price score', async () => {
  const { sliders, scores, priceCap, capLabel } = await setup([
    { id: 'a', name: 'A', price: 1, scores: [['Max', 50, undefined, 10]] },
    { id: 'b', name: 'B', price: 5, scores: [['Max', 50]] },
    { id: 'c', name: 'C', price: 2, scores: [['Max', 50, undefined, 1]] }
  ], '/providers/example/')
  for (const [index, slider] of sliders.entries()) {
    slider.value = index === 1 ? '1' : '0'
    slider.dispatch('input')
  }
  priceCap().value = '70'
  priceCap().dispatch('input')
  assert.equal(capLabel(), 'Max blend price ($3.50)')
  assert.deepEqual(scores().map(cell => cell.dataset.sort).sort(), ['', '0.300', '0.700'])
})

test('max blend price cap excludes models priced above it from the combined score', async () => {
  const { sliders, scores, priceCap } = await setup([
    { id: 'a', name: 'A', price: 1, scores: [['Max', 50]] },
    { id: 'b', name: 'B', price: 2, scores: [['Max', 50]] },
    { id: 'c', name: 'C', price: 4, scores: [['Max', 50]] }
  ], '/providers/example/')
  for (const [index, slider] of sliders.entries()) {
    slider.value = index === 1 ? '1' : '0'
    slider.dispatch('input')
  }
  priceCap().value = '60'
  priceCap().dispatch('input')
  assert.deepEqual(scores().map(cell => cell.dataset.sort).sort(), ['', '0.000', '1.000'])
})

test('highlights rows matching comma-separated model IDs inside the new fact cell', async () => {
  const { grid, rows, highlightInput, onlyHighlightedToggle, setHighlightIds } = await setup([
    { id: 'gpt-6-astra', name: 'GPT-6 Astra', price: 1 },
    { id: 'gpt-6-astra-healthcare', name: 'GPT-6 Astra Healthcare', price: 2 },
    { id: 'claude-fable-5-1', name: 'Claude Fable 5.1', price: 3 }
  ])
  const input = highlightInput()
  const toggle = onlyHighlightedToggle()
  assert.ok(input)
  assert.ok(toggle)
  const factCell = grid.children.find((cell: any) => cell.children[0]?.textContent === 'Highlight/Filter models')
  assert.ok(factCell)
  assert.ok(factCell.children[1].children.includes(input))
  assert.ok(factCell.children[1].children.some((child: any) => child.children?.includes(toggle)))

  setHighlightIds(' gpt-6-astra , , claude-fable-5.1 , ')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [true, false, true])

  setHighlightIds('')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [false, false, false])
})

test('wildcard in highlighted model IDs matches zero or more characters', async () => {
  const { rows, setHighlightIds } = await setup([
    { id: 'mistral-5', price: 1 },
    { id: 'mistral-5-flash', price: 2 },
    { id: 'mistral-5-nano', price: 3 },
    { id: 'mistral-6', price: 4 }
  ])

  setHighlightIds('mistral-5*')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [true, true, true, false])

  setHighlightIds('mistral-*-nano')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [false, false, true, false])
})

test('incomplete rows control is only shown in debug mode', async () => {
  const isIncompleteCell = (cell: any) => cell.children[0]?.textContent === 'Incomplete rows'
  const models = [{ id: 'gpt-6-astra', name: 'GPT-6 Astra', price: 1 }]

  const { grid } = await setup(models)
  assert.equal(grid.children.find(isIncompleteCell), undefined)

  const debug = await setup(models, '/providers/example/', {
    localStorage: { getItem: key => key === 'debug' ? 'true' : null, setItem() {} }
  })
  assert.ok(debug.grid.children.find(isIncompleteCell))
})

test('highlights canonical links on non-provider pages and Bedrock/OpenRouter variants', async () => {
  const { rows: homeRows, setHighlightIds: setHomeIds } = await setup([
    { id: 'gpt-6-astra', price: 1, copyValue: null, href: '/models/openai/gpt-6-astra' },
    { id: 'claude-fable-5-1', price: 2, copyValue: null, href: '/models/anthropic/claude-fable-5-1' },
    { id: 'gemini-4-carbon', price: 3, copyValue: null, href: '/models/google/gemini-4-carbon' }
  ], '/')
  setHomeIds('gpt-6-astra, anthropic/claude-fable-5.1')
  assert.deepEqual(homeRows.map(row => row.classList.contains('blend-highlighted')), [true, true, false])

  const { rows: providerRows, setHighlightIds: setProviderIds } = await setup([
    {
      id: 'openai/gpt-6-astra',
      price: 1,
      copyValue: 'openrouter/openai/gpt-6-astra',
      copySource: 'openai/gpt-6-astra',
      href: '/models/openai/gpt-6-astra'
    },
    {
      id: 'openai/gpt-6-astra-pro',
      price: 5,
      copyValue: 'openrouter/openai/gpt-6-astra-pro',
      copySource: 'openai/gpt-6-astra-pro',
      href: '/models/openai/gpt-6-astra'
    },
    {
      id: 'us.anthropic.claude-fable-5-1',
      price: 3,
      copyValue: 'amazon-bedrock/us.anthropic.claude-fable-5-1',
      copySource: 'us.anthropic.claude-fable-5-1',
      href: '/models/anthropic/claude-fable-5-1'
    },
    {
      id: 'global.anthropic.claude-fable-5-1',
      price: 3,
      copyValue: 'amazon-bedrock/global.anthropic.claude-fable-5-1',
      copySource: 'global.anthropic.claude-fable-5-1',
      href: '/models/anthropic/claude-fable-5-1'
    }
  ])
  setProviderIds('gpt-6-astra, claude-fable-5.1')
  assert.deepEqual(providerRows.map(row => row.classList.contains('blend-highlighted')), [true, false, true, true])
  setProviderIds('us.anthropic.claude-fable-5-1')
  assert.deepEqual(providerRows.map(row => row.classList.contains('blend-highlighted')), [false, false, true, false])
})

test('only highlighted toggle filters rows, updates adjacent price coloring, and keeps scores', async () => {
  const { rows, visibleRows, scores, column, setHighlightIds, toggleOnlyHighlighted } = await setup([
    { id: 'gpt-6-astra', name: 'GPT-6 Astra', price: 1, scores: [['Max', 60]] },
    { id: 'middle', name: 'Middle', price: 2, scores: [['Max', 40]] },
    { id: 'claude-fable-5-1', name: 'Claude Fable 5.1', price: 1, scores: [['Max', 50]] }
  ])
  const initialScores = scores().map(cell => cell.dataset.sort)
  const colored = () => column('Blend').map(cell => Boolean(cell.children[0]?.style.color))
  assert.deepEqual(colored(), [false, false, false])

  setHighlightIds('gpt-6-astra, claude-fable-5.1')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [true, false, true])

  toggleOnlyHighlighted(true)
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlight-hidden')), [false, true, false])
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [false, false, false])
  assert.deepEqual(visibleRows().map(row => row.cells[0].textContent), ['$1 / $1', '$1 / $1'])
  assert.deepEqual(colored(), [true, false, true])
  assert.deepEqual(scores().map(cell => cell.dataset.sort), initialScores)

  toggleOnlyHighlighted(false)
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlight-hidden')), [false, false, false])
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [true, false, true])
  assert.deepEqual(colored(), [false, false, false])
})

test('only highlighted filter stays synchronized when toggling By effort in either order', async () => {
  const { visibleRows, setHighlightIds, toggleOnlyHighlighted, toggleEffort } = await setup([
    { id: 'gpt-6-astra', name: 'GPT-6 Astra', price: 1, scores: [['Low', 20], ['Max', 60]] },
    { id: 'other', name: 'Other', price: 2, scores: [['Max', 50]] }
  ])
  setHighlightIds('gpt-6-astra')
  toggleOnlyHighlighted(true)
  assert.equal(visibleRows().length, 1)

  toggleEffort(true)
  assert.equal(visibleRows().length, 2)
  assert.ok(visibleRows().every(row => !row.classList.contains('blend-highlighted')))

  setHighlightIds('other')
  assert.equal(visibleRows().length, 1)
  assert.equal(visibleRows()[0].cells[0].textContent, '$2 / $2 (Max)')

  toggleEffort(false)
  assert.equal(visibleRows().length, 1)
  assert.equal(visibleRows()[0].cells[0].textContent, '$2 / $2')

  setHighlightIds('')
  assert.equal(visibleRows().length, 0)
  toggleOnlyHighlighted(false)
  assert.equal(visibleRows().length, 2)
})

test('persists highlighted model IDs across page loads while leaving the filter toggle off', async () => {
  const storage = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    }
  }
  const page1 = await setup([
    { id: 'gpt-6-astra', price: 1 },
    { id: 'other', price: 2 }
  ], '/providers/example/', { localStorage })
  page1.setHighlightIds('gpt-6-astra')
  page1.toggleOnlyHighlighted(true)

  const page2 = await setup([
    { id: 'gpt-6-astra', price: 1 },
    { id: 'other', price: 2 }
  ], '/providers/example/', { localStorage })
  assert.equal(page2.highlightInput().value, 'gpt-6-astra')
  assert.equal(Boolean(page2.onlyHighlightedToggle().checked), false)
  assert.deepEqual(page2.rows.map(row => row.classList.contains('blend-highlighted')), [true, false])
  assert.equal(page2.visibleRows().length, 2)
})

test('mounts highlight controls and empty state on model detail pages', async () => {
  const {
    section,
    rows,
    visibleRows,
    highlightInput,
    onlyHighlightedToggle,
    setHighlightIds,
    toggleOnlyHighlighted,
    notifyHiddenChange
  } = await setup([
    { id: 'gemini-helium', price: 1, copyValue: 'google/gemini-helium', copySource: 'gemini-helium' },
    { id: 'vertex/gemini-helium', price: 2, copyValue: 'vertex/google/gemini-helium',
      copySource: 'google/gemini-helium' },
    { id: 'bedrock/gemini-helium', price: 3, copyValue: 'bedrock/us.google.gemini-helium',
      copySource: 'us.google.gemini-helium' }
  ], '/models/google/gemini-helium/')
  assert.ok(highlightInput())
  assert.ok(onlyHighlightedToggle())

  const emptyMessage = () => section.children.find((child: any) => child.classList?.contains('blend-highlight-empty'))
  assert.equal(emptyMessage().hidden, true)

  setHighlightIds('us.google.gemini-helium')
  assert.deepEqual(rows.map(row => row.classList.contains('blend-highlighted')), [false, false, true])

  toggleOnlyHighlighted(true)
  assert.equal(visibleRows().length, 1)
  assert.equal(emptyMessage().hidden, true)

  rows[2].hidden = true
  notifyHiddenChange(rows[2])
  assert.equal(emptyMessage().hidden, false)

  rows[2].hidden = false
  notifyHiddenChange(rows[2])
  assert.equal(emptyMessage().hidden, true)

  setHighlightIds('nonexistent-model')
  assert.equal(visibleRows().length, 0)
  assert.equal(emptyMessage().hidden, false)

  toggleOnlyHighlighted(false)
  assert.equal(visibleRows().length, 3)
  assert.equal(emptyMessage().hidden, true)
})

test('shows effort multi-selectors when By effort is checked and filters effort rows', async () => {
  const { section, visibleRows, header, column, sortBy, toggleEffort, effortOptions, toggleEffortOption } = await setup(
    [
      { id: 'alpha', name: 'Alpha', price: 1,
        scores: [['Non-reasoning', 10], ['Low', 20], ['Medium', 35], ['Max', 60]] },
      { id: 'beta', name: 'Beta', price: 2, scores: [[undefined, 40]] },
      { id: 'gamma', name: 'Gamma', price: 2, scores: [['Reasoning', 45]] }
    ]
  )
  const emptyMessage = () => section.children.find((child: any) => child.classList?.contains('blend-highlight-empty'))
  const scoreIndex = header('Peak Intelligence').cellIndex
  const effortScores = () => visibleRows().map(row => row.cells[scoreIndex].textContent)
  const options = effortOptions()
  assert.equal(options.hidden, true)
  assert.deepEqual(
    options.children.map((label: any) => label.textContent.trim()),
    ['Other', 'Non-reasoning', 'Low', 'Medium', 'High', 'Xhigh', 'Max']
  )
  assert.ok(options.children.every((label: any) => label.children[0].checked))

  toggleEffort(true)
  assert.equal(options.hidden, false)
  assert.equal(visibleRows().length, 6)

  sortBy('Score')
  toggleEffortOption('Non-reasoning', false)
  toggleEffortOption('Low', false)
  toggleEffortOption('Other', false)
  assert.deepEqual(effortScores(), ['35', '60'])
  assert.deepEqual(column('Score').map(cell => cell.dataset.sort), ['0.667', '1.000'])

  toggleEffortOption('Medium', false)
  toggleEffortOption('Max', false)
  assert.equal(visibleRows().length, 0)
  assert.equal(emptyMessage().hidden, false)

  toggleEffortOption('Max', true)
  toggleEffortOption('Medium', true)
  assert.equal(emptyMessage().hidden, true)

  toggleEffortOption('Non-reasoning', true)
  assert.deepEqual(effortScores(), ['10', '35', '60'])

  toggleEffort(false)
  assert.equal(options.hidden, true)
  assert.equal(visibleRows().length, 3)

  toggleEffort(true)
  assert.equal(options.hidden, false)
  assert.deepEqual(effortScores(), ['10', '35', '60'])
})

test('does not add Released or Updated columns on the homepage', async () => {
  const homepage = await setup(
    models.map(model => ({ ...model, released: '2026-12-10' })),
    '/',
    { time: Date.parse('2026-12-10') }
  )
  assert.equal(homepage.header('Released'), undefined)
  assert.equal(homepage.header('Updated'), undefined)
  assert.ok(homepage.header('Blend'))
  assert.ok(homepage.header('Score'))
  assert.match(homepage.scores()[0].title, /Release 100%/)
  homepage.toggleEffort(true)
  assert.equal(homepage.visibleRows().length, 4)

  const provider = await setup(models, '/providers/example/')
  assert.ok(provider.header('Released'))
  assert.ok(provider.header('Updated'))
})

test('persists selected efforts across page loads', async () => {
  const storage = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    }
  }
  const page1 = await setup([
    { id: 'alpha', name: 'Alpha', price: 1, scores: [['Low', 20], ['Medium', 35], ['Max', 60]] }
  ], '/providers/example/', { localStorage })
  page1.toggleEffort(true)
  page1.toggleEffortOption('Low', false)
  page1.toggleEffortOption('Medium', false)

  const page2 = await setup([
    { id: 'alpha', name: 'Alpha', price: 1, scores: [['Low', 20], ['Medium', 35], ['Max', 60]] }
  ], '/providers/example/', { localStorage })
  const scoreIndex = page2.header('Peak Intelligence').cellIndex
  assert.equal(page2.effortOptions().hidden, true)
  page2.toggleEffort(true)
  assert.deepEqual(
    page2.effortOptions().children.map((label: any) => [label.textContent.trim(), label.children[0].checked]),
    [
      ['Other', true],
      ['Non-reasoning', true],
      ['Low', false],
      ['Medium', false],
      ['High', true],
      ['Xhigh', true],
      ['Max', true]
    ]
  )
  assert.deepEqual(page2.visibleRows().map(row => row.cells[scoreIndex].textContent), ['60'])
})
