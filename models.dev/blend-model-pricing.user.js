// ==UserScript==
// @name        models.dev Blend Model Pricing
// @namespace   shiftgeist
// @icon        https://www.google.com/s2/favicons?sz=64&domain=models.dev
// @version     0.0.14
//
// @match       https://models.dev/*
// @grant       none
// @run-at      document-idle
//
// @author      shiftgeist
// @description Show blended token prices, model release dates, and Artificial Analysis Intelligence Index scores
// @license     GNU GPLv3
//
// @homepage    https://github.com/shiftgeist/userscripts
// @updateURL   https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/models.dev/blend-model-pricing.user.js
// @downloadURL https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/models.dev/blend-model-pricing.user.js
// @supportURL  https://github.com/shiftgeist/userscripts/issues
// ==/UserScript==
;(() => {
  'use strict'

  const debug = window.localStorage.getItem('debug') === 'true'
  const $ = (selector, parent = document) => parent.querySelector(selector)
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)]
  const feedBase = 'https://raw.githubusercontent.com/lamp23333/arena-ai-leaderboards/refs/heads/data/'
  const costFeed = 'https://raw.githubusercontent.com/garo-pro/aa-leaderboards/refs/heads/main/internal/llms.json'
  const archiveUrl =
    'https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/models.dev/score-archive/arena.json'
  const scoreCacheKey = 'blend-model-pricing:scores-boards'
  const highlightModelsKey = 'blend-model-pricing:highlighted-models'
  const stickyModelColumnKey = 'blend-model-pricing:sticky-model-column'
  const selectedEffortsKey = 'blend-model-pricing:selected-efforts'
  const scoreCacheVersion = typeof GM_info === 'undefined' ? null : GM_info.script.version
  const scoreRefreshInterval = 24 * 60 * 60 * 1000
  const priceCapStep = 5
  const intelligenceEfforts = ['Non-reasoning', 'Reasoning', 'Low', 'Medium', 'High', 'Xhigh', 'Max']
  const arenaKeys = ['arena']
  const intelligenceTitle = 'Highest measured Artificial Analysis Intelligence Index'
  const averageTitle = 'Mean across scored efforts; coverage shown on hover'
  const detailSlug = /^\/models\/[^/]+\/([^/]+)\/?$/.exec(window.location.pathname)?.[1]
  const forceRefresh = new URL(window.location.href).searchParams.get('refresh') === 'true'
  if (forceRefresh) {
    const url = new URL(window.location.href)
    url.searchParams.delete('refresh')
    url.searchParams.delete('last_refreshed')
    const query = url.searchParams.toString()
    const lastRefreshed = `last_refreshed=${new Date().toISOString()}`
    window.history.replaceState(window.history.state, '',
      `${url.pathname}?${query ? `${query}&` : ''}${lastRefreshed}${url.hash}`)
  }
  let scoreRefresh
  let arenaLookup = slug => undefined
  let modelMetadata

  function loadModelMetadata() {
    modelMetadata ??= fetchModelMetadata()
    return modelMetadata
  }

  async function fetchModelMetadata() {
    const url = '/api.json'
    const refreshInterval = 24 * 60 * 60 * 1000
    let cache
    try {
      cache = await window.caches?.open('blend-model-pricing:metadata')
      const cached = await cache?.match(url)
      const age = Date.now() - Number(cached?.headers.get('x-cached-at') ?? NaN)
      if (!forceRefresh && age >= 0 && age < refreshInterval) return await cached.json()
    } catch {}

    const response = await fetch(url)
    if (!response.ok) throw new Error(`Model metadata request failed: ${response.status}`)
    if (!cache) return response.json()

    const body = await response.text()
    const metadata = JSON.parse(body)
    await cache.put(url, new Response(body, { headers: { 'x-cached-at': String(Date.now()) } })).catch(() => {})
    return metadata
  }

  function log(...params) {
    if (debug) console.debug('[Blend]', ...params)
  }

  function createElement(tagName, properties = {}, children = []) {
    const element = document.createElement(tagName)
    Object.assign(element, properties)
    element.append(...children)
    return element
  }

  function waitForElement(selector, callback) {
    const existing = $(selector)
    if (existing) return callback(existing)

    const observer = new MutationObserver(() => {
      const element = $(selector)
      if (!element) return
      observer.disconnect()
      callback(element)
    })
    observer.observe(document.documentElement, { childList: true, subtree: true })
  }

  const usdFormatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2
  })
  const currency = {
    format: (amount) => usdFormatter.format(amount),
    parse: (text) => /^\$[\d,.]+$/.test(text) ? Number(text.slice(1).replace(/,/g, '')) : NaN
  }
  const scoreFormatter = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 })

  function parsePrices(prices) {
    return prices.split('/').map(v => v.trim()).map(currency.parse)
  }

  function blend([inputPrice, outputPrice] = [2, 10], [inputTokens, outputTokens] = [1_000_000, 1_000_000]) {
    const totalTokens = inputTokens + outputTokens
    if (totalTokens === 0) return 0

    const inputShare = inputTokens / totalTokens
    const outputShare = outputTokens / totalTokens

    return inputPrice * inputShare + outputPrice * outputShare
  }

  function colorHue(hex) {
    if (!/^#[\da-f]{6}$/i.test(hex ?? '')) return undefined
    const [r, g, b] = [1, 3, 5].map(index => {
      const channel = parseInt(hex.slice(index, index + 2), 16) / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    const bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    if (Math.hypot(a, bb) < 0.03) return undefined
    return (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360
  }

  function readScoreCache() {
    try {
      const cache = JSON.parse(window.localStorage.getItem(scoreCacheKey))
      return cache?.version === scoreCacheVersion && cache.includesTotalCost ? cache : {}
    } catch {
      return {}
    }
  }

  async function refreshScoreCache() {
    return navigator.locks.request(scoreCacheKey, async () => {
      const cache = readScoreCache()
      const lastAttempt = Date.now()
      if (!forceRefresh && lastAttempt - (cache.lastAttempt ?? 0) < scoreRefreshInterval) {
        return cache
      }

      const attempt = { version: scoreCacheVersion, includesTotalCost: true, lastAttempt }
      window.localStorage.setItem(scoreCacheKey, JSON.stringify({ ...cache, ...attempt }))
      const fetchJson = async url => {
        const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
        if (!response.ok) throw new Error(`Score feed ${url} returned HTTP ${response.status}`)
        return response.json()
      }
      const latest = path => fetchJson(`${feedBase}${path}/latest.json`)
      const arenaBoards = { arena: 'webdev', textArena: 'text', agentArena: 'agent-capability' }
      const [{ date: aaDate }, { path: arenaPath }] = await Promise.all([latest('data-aa'), latest('data')])
      const [{ models: aaModels }, { models: costModels }, archive, ...arenaResponses] = await Promise.all([
        fetchJson(`${feedBase}data-aa/${aaDate}.json`),
        fetchJson(costFeed),
        fetchJson(archiveUrl).catch(() => undefined),
        ...Object.values(arenaBoards).map(board => fetchJson(`${feedBase}data/${arenaPath}/${board}.json`))
      ])
      if (!Array.isArray(aaModels) || !aaModels.length) throw new Error('Invalid score feed')
      const costs = new Map(costModels.map(({ name, intelligence_index_cost, creator }) => [name, [
        intelligence_index_cost?.cost_per_task?.total_cost ?? null,
        creator?.color ?? null
      ]]))
      const scores = aaModels.map(({ model, name_full, index, release_date, speed }) => {
        const effort = /\(([^,()]+)[^()]*\)\s*$/.exec(name_full)?.[1] ?? null
        const [cost, color] = costs.get(name_full) ?? []
        return [model, Number.isFinite(index) ? Math.round(index) : null, release_date ?? null, effort, name_full,
          speed ?? null, cost ?? null, color ?? null]
      })
      const round = value => Number.isFinite(value) ? Math.round(value) : null
      const arena = Object.fromEntries(
        Object.entries(arenaBoards).map(([key, board], index) => {
          const live = arenaResponses[index].models.map((
            { model, score, ci, model_display }
          ) => [model, round(score), round(ci), model_display])
          const liveModels = new Set(live.map(([model]) => model))
          const archived = Object.entries(archive?.boards?.[board.replaceAll('-', '_')] ?? {})
            .filter(([model]) => !liveModels.has(model))
            .map(([model, { score }]) => [model, round(score), null, null])
          return [key, [...live, ...archived]]
        })
      )

      const updated = { ...attempt, scores, arena }
      window.localStorage.setItem(scoreCacheKey, JSON.stringify(updated))
      return updated
    })
  }

  function scoreMatchSlug(slug) {
    return slug?.toLowerCase().replace(/[._]/g, '-')
      .replace(/^claude-(\d+(?:-\d+)*)-(haiku|sonnet|opus)(?=-|$)/, 'claude-$2-$1')
  }

  function normalizeModelSlug(slug) {
    return scoreMatchSlug(slug)?.replace(/[^a-z0-9]/g, '')
  }

  function normalizeHighlightId(id) {
    const normalized = id?.trim().toLowerCase().replace(/[._]/g, '-')
    if (!normalized) return ''
    const slash = normalized.lastIndexOf('/')
    return slash === -1
      ? scoreMatchSlug(normalized)
      : `${normalized.slice(0, slash + 1)}${scoreMatchSlug(normalized.slice(slash + 1))}`
  }

  function matchesModelToken(candidates, token) {
    const hasSlash = token.includes('/')
    const pattern = new RegExp(
      `^${token.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`
    )
    return candidates.some(candidate => {
      const normalized = normalizeHighlightId(candidate)
      return pattern.test(normalized) || (!hasSlash && pattern.test(normalized.split('/').at(-1)))
    })
  }

  function setClass(element, className, enabled) {
    if (enabled === element.classList.contains(className)) return
    element.classList[enabled ? 'add' : 'remove'](className)
  }

  function readStickyModelColumn() {
    try {
      return window.localStorage.getItem(stickyModelColumnKey) === 'true'
    } catch {
      return false
    }
  }

  function saveStickyModelColumn(value) {
    try {
      window.localStorage.setItem(stickyModelColumnKey, String(value))
    } catch {}
  }

  function readHighlightModels() {
    try {
      return window.localStorage.getItem(highlightModelsKey) ?? ''
    } catch {
      return ''
    }
  }

  function saveHighlightModels(value) {
    try {
      window.localStorage.setItem(highlightModelsKey, value)
    } catch {}
  }

  function readSelectedEfforts() {
    try {
      const saved = window.localStorage.getItem(selectedEffortsKey)
      if (!saved) return null
      const parsed = JSON.parse(saved)
      return Array.isArray(parsed) ? new Set(parsed) : null
    } catch {
      return null
    }
  }

  function saveSelectedEfforts(efforts) {
    try {
      window.localStorage.setItem(selectedEffortsKey, JSON.stringify(efforts))
    } catch {}
  }

  function parseVersionedSlug(slug) {
    const match = /^(.+?)-(\d+(?:-\d+)*)(?:-(.+))?$/.exec(slug ?? '')
    if (!match) return null
    const [, family, version, suffix = ''] = match
    return { key: `${family}\n${suffix}`, version: version.split('-').map(Number) }
  }

  function compareVersions(a, b) {
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
      const difference = (a[index] ?? 0) - (b[index] ?? 0)
      if (difference) return difference
    }
    return 0
  }

  function lookupScores(scores = []) {
    const scoresByModel = new Map()
    const modelsByName = new Map()
    const snapshotsByName = new Map()
    const benchmarks = []
    const normalizeName = name => name?.replace(/\s*\([^()]*\)\s*$/, '').trim().toLowerCase().replace(/\s+/g, ' ')
    const indexName = (index, name, key) => {
      const previous = index.get(name)
      index.set(name, previous === undefined || previous === key ? key : null)
    }
    for (const [slug, score, releaseDate, effort, name, tps, benchmarkCost, creatorColor] of scores) {
      if (!Number.isFinite(score) || (effort && !intelligenceEfforts.includes(effort))) continue
      const modelSlug = effort
        ? scoreMatchSlug(slug).replace(new RegExp(`-${effort.toLowerCase()}$`), '')
        : scoreMatchSlug(slug)
      const entry = { slug, score, releaseDate, effort, modelSlug, tps, benchmarkCost, hue: colorHue(creatorColor) }
      const key = normalizeModelSlug(modelSlug)
      const variants = scoresByModel.get(key) ?? []
      variants.push(entry)
      scoresByModel.set(key, variants)
      const nameKey = normalizeName(name)
      if (nameKey) {
        indexName(modelsByName, nameKey, key)
        const snapshotName = nameKey.replace(/\s+(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/, '')
        if (snapshotName !== nameKey) indexName(snapshotsByName, snapshotName, key)
      }
      benchmarks.push(entry)
    }

    return (slug, name) => {
      const modelSlug = scoreMatchSlug(slug)
      const variants = scoresByModel.get(normalizeModelSlug(modelSlug)) ?? []
      if (variants.length) return variants
      let candidate = normalizeName(name)
      while (candidate) {
        const match = modelsByName.has(candidate) ? modelsByName.get(candidate) : snapshotsByName.get(candidate)
        if (match) return scoresByModel.get(match)
        if (match === null) break
        candidate = candidate.slice(0, Math.max(0, candidate.lastIndexOf(' ')))
      }
      if (!modelSlug) return []

      const prefix = `${modelSlug}-`
      const revisions = benchmarks.filter(entry =>
        entry.modelSlug.startsWith(prefix)
        && /^\d+(?:-\d+)*$/.test(entry.modelSlug.slice(prefix.length))
        && /^\d{4}-\d{2}-\d{2}$/.test(entry.releaseDate)
      )
      const latest =
        revisions.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.slug.localeCompare(b.slug))[0]
      if (latest) return scoresByModel.get(normalizeModelSlug(latest.modelSlug))
      const target = parseVersionedSlug(modelSlug)
      let older
      for (const entry of benchmarks) {
        const parsed = parseVersionedSlug(entry.modelSlug)
        if (!parsed || parsed.key !== target?.key || compareVersions(parsed.version, target.version) >= 0) continue
        if (!older || compareVersions(parsed.version, older.version) > 0) {
          older = { ...parsed, modelSlug: entry.modelSlug }
        }
      }
      return older ? scoresByModel.get(normalizeModelSlug(older.modelSlug)) : []
    }
  }

  function arenaBaseSlug(model) {
    return model.replace(/-\d{8}$/, '').replace(/-(?:max|xhigh|high|medium|low|minimal)$/, '')
  }

  function bestArenaByBase(arena) {
    const best = new Map()
    for (const [model, score, ci, name] of arena) {
      if (!Number.isFinite(score)) continue
      const key = normalizeModelSlug(arenaBaseSlug(model))
      if (!best.has(key) || score > best.get(key).score) best.set(key, { score, ci, name, model })
    }
    return best
  }

  function lookupArena(boards = {}, scores = []) {
    const bestByBoard = Object.values(boards).map(bestArenaByBase)
    const keys = new Set(bestByBoard.flatMap(best => [...best.keys()]))
    const averages = new Map([...keys].map(key => {
      const boardScores = bestByBoard.map(best => best.get(key)?.score).filter(Number.isFinite)
      return [key, boardScores.reduce((sum, score) => sum + score, 0) / boardScores.length]
    }))
    const indexScores = scores.map(([, score]) => score).filter(Number.isFinite)
    const averageScores = [...averages.values()]
    const [indexMin, indexMax] = [Math.min(...indexScores), Math.max(...indexScores)]
    const [ratingMin, ratingMax] = [Math.min(...averageScores), Math.max(...averageScores)]
    const toIndex = rating =>
      ratingMin === ratingMax
        ? indexMin
        : indexMin + (rating - ratingMin) / (ratingMax - ratingMin) * (indexMax - indexMin)
    return slug => {
      const key = normalizeModelSlug(slug)
      if (!averages.has(key)) return undefined
      const score = averages.get(key)
      return { score, index: toIndex(score) }
    }
  }

  function getIntelligenceScore(findScore, slug, name) {
    const scoredEfforts = new Map()
    const benchmarks = findScore(slug, name)
    const hasLabeledEffort = benchmarks.some(benchmark => benchmark.effort)
    for (const benchmark of benchmarks) {
      if (hasLabeledEffort && !benchmark.effort) continue
      if (benchmark.score > (scoredEfforts.get(benchmark.effort)?.score ?? -Infinity)) {
        scoredEfforts.set(benchmark.effort, benchmark)
      }
    }
    const entries = [...scoredEfforts.values()].sort((a, b) => b.score - a.score)
    const entry = entries[0]
    const value = entry ? String(entry.score) : ''
    const fallback = Boolean(entry && normalizeModelSlug(entry.modelSlug) !== normalizeModelSlug(slug))
    const coverage = hasLabeledEffort
      ? `Coverage ${entries.length}/${intelligenceEfforts.length} efforts`
      : 'Effort not specified'
    const title = entry
      ? `${entry.effort ? `${entry.effort} effort` : coverage}${fallback ? ` · Fallback score from ${entry.slug}` : ''}`
      : ''
    const marker = fallback ? '*' : ''
    const text = entry ? `${value}${marker}` : '-'
    const average = entries.reduce((sum, benchmark) => sum + benchmark.score, 0) / entries.length
    const averageText = entry ? `${average.toFixed(1)}${marker}` : '-'
    const averageCoverage = entry ? coverage : ''
    const arena = arenaLookup(slug)
    const arenaIndex = Number.isFinite(arena?.index) ? arena.index : NaN
    const blended = entry && Number.isFinite(arenaIndex) ? (average + arenaIndex) / 2 : entry ? average : arenaIndex
    return { value, title, text, fallback, matchedSlug: entry?.slug, average: entry ? average : '', averageText,
      averageCoverage, entries, tps: entry?.tps, benchmarkCost: entry?.benchmarkCost, arena: arena?.score, arenaIndex,
      estimated: !entry && Number.isFinite(arenaIndex), blended }
  }

  async function loadScores(showScores) {
    const show = ({ scores = [], arena = {} }) => {
      arenaLookup = lookupArena(arena, scores)
      return showScores(lookupScores(scores))
    }
    try {
      await show(readScoreCache())
      scoreRefresh ??= refreshScoreCache()
      await show(await scoreRefresh)
    } catch (error) {
      console.warn('[Blend] Could not update Intelligence Index:', error)
    }
  }

  function showDetailScore(grid) {
    const facts = $$('dt', grid)
    const released = facts.find(term => term.textContent.trim() === 'Release')?.nextElementSibling
    const updated = facts.find(term => term.textContent.trim() === 'Updated')?.nextElementSibling
    highlightUpdated(released, updated)
    const averageValue = createElement('dd', { textContent: '-' })
    grid.append(
      createElement('div', {}, [createElement('dt', { textContent: 'Intelligence', title: averageTitle }),
        averageValue])
    )
    const value = createElement('dd', { textContent: '-' })
    grid.append(createElement('div', { className: 'blend-intelligence-fact' }, [
      createElement('dt', { textContent: 'Peak Intelligence', title: intelligenceTitle }),
      value
    ]))
    document.head.append(createElement('style', {
      textContent: `
        .blend-intelligence-fact { position: relative; }
        .blend-intelligence-fact a::after { content: ''; position: absolute; inset: 0; }
        .blend-intelligence-fact a:focus-visible::after { outline: 2px solid currentColor; }
      `
    }))
    const [, , providerId] = window.location.pathname.split('/')
    const modelName = loadModelMetadata().then(providers => providers[providerId]?.models?.[detailSlug]?.name)
      .catch(() => undefined)
    loadScores(async findScore => {
      const { text, title, matchedSlug, averageText, averageCoverage } = getIntelligenceScore(
        findScore,
        detailSlug,
        await modelName
      )
      averageValue.textContent = averageText
      averageValue.title = averageCoverage
      value.replaceChildren(matchedSlug
        ? createElement('a', {
          href: `https://artificialanalysis.ai/models/${encodeURIComponent(matchedSlug)}`,
          ariaLabel: `Intelligence Index: ${text} on Artificial Analysis`,
          textContent: text,
          title
        })
        : text)
    })
  }

  function highlightUpdated(released, updated) {
    const releaseDate = released?.textContent.trim()
    const updatedDate = updated?.textContent.trim()
    const datePattern = /^\d{4}-\d{2}-\d{2}$/
    if (datePattern.test(releaseDate) && datePattern.test(updatedDate) && releaseDate !== updatedDate) {
      updated.style.fontWeight = 'bold'
    }
  }

  function removeUniformColumns(table) {
    const names = ['Reasoning', 'Tool Call', 'Temperature', ...(window.location.pathname === '/' ? [] : ['Structured'])]
    const headers = $$('thead > tr > th', table)
    const rows = $$('tbody > tr', table).filter(row => !row.classList.contains('empty-row'))
    if (!rows.length) return []
    const uniform = headers.flatMap((header, index) => {
      const name = ($('button', header) ?? header).textContent.replace(/[↑↓]/g, '').trim()
      if (!names.includes(name)) return []
      const values = new Set(rows.map(row => row.cells[index]?.textContent.trim()))
      return values.size === 1 ? [{ header, index, name, value: [...values][0] }] : []
    })
    for (const { header, index } of [...uniform].reverse()) {
      header.remove()
      rows.forEach(row => row.cells[index].remove())
    }
    return uniform.map(({ name, value }) => [name, value])
  }

  function main(table) {
    log('Target element found:', table)

    const removedFacts = removeUniformColumns(table)
    const thCells = $$('thead > tr > th', table)
    const headerName = header => ($('button', header) ?? header).textContent.replace(/[↑↓]/g, '').trim()
    const releaseIndex = thCells.findIndex(header => /^Released?$/.test(headerName(header)))
    const updatedIndex = thCells.findIndex(header => headerName(header) === 'Updated')
    if (releaseIndex !== -1 && updatedIndex !== -1) {
      $$('tbody > tr', table).forEach(row => highlightUpdated(row.cells[releaseIndex], row.cells[updatedIndex]))
    }
    log('thCells', thCells)

    const priceCellTh = thCells.find(v => v.textContent.replace(/[↑↓]/g, '').trim().toLowerCase() === 'price')
    log('priceCellTh', priceCellTh, thCells.indexOf(priceCellTh))
    if (!priceCellTh) return

    const blendTh = createElement('th', { scope: 'col' })
    blendTh.className = 'sortable'
    blendTh.dataset.type = 'number'
    const indicator = createElement('span', { className: 'sort-indicator' })
    indicator.setAttribute('aria-hidden', 'true')
    const button = createElement('button', { type: 'button', className: 'sort-button' }, ['Blend', indicator])
    blendTh.append(button)
    priceCellTh.after(blendTh)
    const showDateCols = window.location.pathname !== '/'
    const releasedTh = showDateCols ? createElement('th', { scope: 'col', className: 'sortable' }) : null
    const lastOriginalHeader = thCells.at(-1)
    const releaseAnchor = lastOriginalHeader === priceCellTh ? blendTh : lastOriginalHeader
    if (releasedTh) {
      const releasedIndicator = createElement('span', { className: 'sort-indicator' })
      releasedIndicator.setAttribute('aria-hidden', 'true')
      releasedTh.append(createElement('button', { type: 'button', className: 'sort-button' }, [
        'Released',
        releasedIndicator
      ]))
      releaseAnchor.after(releasedTh)
    }
    const updatedTh = showDateCols ? createElement('th', { scope: 'col', className: 'sortable' }) : null
    if (updatedTh) {
      const updatedIndicator = createElement('span', { className: 'sort-indicator' })
      updatedIndicator.setAttribute('aria-hidden', 'true')
      updatedTh.append(createElement('button', { type: 'button', className: 'sort-button' }, [
        'Updated',
        updatedIndicator
      ]))
      releasedTh.after(updatedTh)
    }
    const scoreTh = detailSlug ? null : createElement('th', { scope: 'col', className: 'sortable' })
    if (scoreTh) {
      scoreTh.dataset.type = 'number'
      const scoreIndicator = createElement('span', { className: 'sort-indicator' })
      scoreIndicator.setAttribute('aria-hidden', 'true')
      scoreTh.append(
        createElement('button', { type: 'button', className: 'sort-button', title: intelligenceTitle }, [
          'Peak Intelligence',
          scoreIndicator
        ])
      )
    }
    const averageTh = scoreTh && createElement('th', { scope: 'col', className: 'sortable' })
    if (averageTh) {
      averageTh.dataset.type = 'number'
      const indicator = createElement('span', { className: 'sort-indicator' })
      indicator.setAttribute('aria-hidden', 'true')
      averageTh.append(createElement('button', { type: 'button', className: 'sort-button', title: averageTitle }, [
        'Intelligence',
        indicator
      ]))
      ;(updatedTh ?? releaseAnchor).after(averageTh)
      averageTh.after(scoreTh)
    }
    const perDollarTh = averageTh && createElement('th', { scope: 'col', className: 'sortable' })
    if (perDollarTh) {
      perDollarTh.dataset.type = 'number'
      const indicator = createElement('span', { className: 'sort-indicator' })
      indicator.setAttribute('aria-hidden', 'true')
      perDollarTh.append(
        createElement('button', {
          type: 'button',
          className: 'sort-button',
          title:
            'Average Intelligence Index across efforts (each effort alone in effort view), averaged with the Arena average where available, divided by blended price'
        }, ['Intelligence per $', indicator])
      )
      scoreTh.after(perDollarTh)
    }
    const benchmarkMetrics = scoreTh
      ? [
        { key: 'tps', label: 'TPS', title: 'Median output tokens per second' },
        { key: 'benchmarkCost', label: 'Benchmark Cost / Task',
          title: 'Intelligence Index benchmark cost per task in USD' },
        { key: 'arena', label: 'Arena Elo',
          title: 'Mean of Code, Text and Agent Capability Arena ratings (higher is better)' }
      ]
      : []
    for (const metric of benchmarkMetrics) {
      metric.header = createElement('th', { scope: 'col', className: 'sortable' })
      metric.header.dataset.type = 'number'
      const indicator = createElement('span', { className: 'sort-indicator' })
      indicator.setAttribute('aria-hidden', 'true')
      metric.header.append(createElement('button', { type: 'button', className: 'sort-button', title: metric.title }, [
        metric.label,
        indicator
      ]))
    }
    perDollarTh?.after(...benchmarkMetrics.map(({ header }) => header))
    const combinedScoreTh = createElement('th', { scope: 'col', className: 'sortable' })
    combinedScoreTh.dataset.type = 'number'
    const combinedScoreIndicator = createElement('span', { className: 'sort-indicator' })
    combinedScoreIndicator.setAttribute('aria-hidden', 'true')
    combinedScoreTh.append(createElement('button', {
      type: 'button',
      className: 'sort-button',
      title: 'Weighted intelligence, price, and recency. ◆ marks the Pareto frontier.'
    }, ['Score', combinedScoreIndicator]))
    const lastHeader = benchmarkMetrics.at(-1)?.header ?? updatedTh ?? releaseAnchor
    lastHeader.after(combinedScoreTh)

    function sortRows(header, direction) {
      const tbody = table.tBodies[0]
      const rows = [...tbody.rows].filter(row => !row.classList.contains('empty-row'))
      const sortValue = row => {
        const cell = row.cells[header.cellIndex]
        const value = cell?.dataset.sort ?? cell?.textContent.trim() ?? ''
        return value === '-' ? '' : value
      }
      rows.sort((a, b) => {
        const aValue = sortValue(a)
        const bValue = sortValue(b)
        if (aValue === '') return bValue === '' ? 0 : 1
        if (bValue === '') return -1
        const comparison = header.dataset.type === 'number'
          ? Number(aValue) - Number(bValue)
          : aValue.localeCompare(bValue, undefined, { numeric: true, sensitivity: 'base' })
        return comparison * (direction === 'ascending' ? 1 : -1)
      })
      rows.forEach(row => tbody.append(row))
      highlightAdjacentRows()
    }

    const sortableHeaders = [
      blendTh,
      ...thCells.slice(thCells.indexOf(priceCellTh) + 1),
      ...(releasedTh ? [releasedTh, updatedTh] : []),
      ...(scoreTh ? [averageTh, scoreTh, perDollarTh] : []),
      ...benchmarkMetrics.map(({ header }) => header),
      combinedScoreTh
    ]
    function setSortDirection(header, direction) {
      $$('.sortable', table).forEach(sortable => {
        sortable.removeAttribute('aria-sort')
        const indicator = $('.sort-indicator', sortable)
        if (indicator) indicator.textContent = ''
      })
      header.setAttribute('aria-sort', direction)
      const indicator = $('.sort-indicator', header)
      if (indicator) indicator.textContent = direction === 'ascending' ? '↑' : '↓'
    }

    sortableHeaders.forEach(header => {
      const sortButton = $('button', header)
      if (!header.classList.contains('sortable') || !sortButton) return
      sortButton.addEventListener('click', event => {
        event.stopImmediatePropagation()
        const direction = header.getAttribute('aria-sort') === 'ascending'
          ? 'descending'
          : 'ascending'
        sortRows(header, direction)
        setSortDirection(header, direction)
      }, true)
    })

    if (updatedTh) setSortDirection(updatedTh, 'descending')
    const priceCells = $$(`tbody > tr > td:nth-child(${thCells.indexOf(priceCellTh) + 1})`, table)
    log('priceCells', priceCells)

    const displayedPrices = new Map()
    const tieHues = new Map()
    const displayedModelNames = new Map()
    const modelNameHues = new Map()
    priceCells.forEach(cell => {
      const parsed = parsePrices(cell.textContent)
      log('parsed', parsed)

      const blended = parsed.length === 2 && parsed.every(Number.isFinite) ? blend(parsed) : NaN
      log('combined', blended)

      const price = Number.isFinite(blended) ? currency.format(blended) : '-'
      log('format', price)

      const blendTd = createElement('td', { className: 'numeric' })
      if (price !== '-') {
        const dollarSign = createElement('span', { textContent: '$' })
        displayedPrices.set(blendTd, { key: price, element: dollarSign })
        blendTd.append(dollarSign, price.slice(1))
      } else {
        blendTd.textContent = price
      }
      blendTd.dataset.sort = Number.isFinite(blended) ? String(blended) : ''
      if (cell.dataset.sort !== undefined) cell.dataset.originalSort = cell.dataset.sort
      cell.dataset.sort = blendTd.dataset.sort

      cell.after(blendTd)
    })

    function readRowIds(row, canonicalId) {
      const copyValue = $('[data-copy-value]', row)?.dataset.copyValue?.trim()
      const copySource = $('.copy-source', row)?.textContent.trim()
      const providerModel = copySource || copyValue?.replace(/^[^/]+\//, '')
      const modelLink = $('a[href^="/models/"]', row)?.getAttribute('href')
      const linkedModel = modelLink?.replace(/^\/models\//, '').replace(/\/$/, '')
      const canonical = linkedModel ?? canonicalId
      return {
        direct: [copyValue, providerModel, ...(providerModel ? [] : [canonical])].filter(Boolean),
        fallback: [linkedModel, canonicalId].filter(Boolean)
      }
    }

    const isVisibleRow = row =>
      !row.hidden
      && !row.classList.contains('blend-effort-source')
      && !row.classList.contains('blend-highlight-hidden')

    function highlightAdjacentRows() {
      const rows = [...table.tBodies[0].rows].filter(isVisibleRow)
      highlightAdjacentMatches(rows.map(row => displayedPrices.get(row.cells[blendTh.cellIndex])), tieHues)
      if (displayedModelNames.size) {
        highlightAdjacentMatches(rows.map(row => displayedModelNames.get(row)), modelNameHues)
      }
    }

    function highlightAdjacentMatches(entries, hues) {
      entries.forEach((entry, index) => {
        if (!entry) return
        const { key, element, hue: creatorHue } = entry
        if (entries[index - 1]?.key !== key && entries[index + 1]?.key !== key) {
          element.style.color = ''
          return
        }
        const hue = hues.get(key) ?? creatorHue ?? Math.random() * 360
        hues.set(key, hue)
        element.style.color = `oklch(55% 0.18 ${hue})`
      })
    }

    highlightAdjacentRows()
    const releaseCells = $$('tbody > tr', table)
      .filter(row => !row.classList.contains('empty-row'))
      .map(row => {
        const cell = releasedTh ? createElement('td', { textContent: '-' }) : null
        if (cell) {
          cell.dataset.sort = ''
          row.append(cell)
        }
        const updatedCell = updatedTh ? createElement('td', { textContent: '-' }) : null
        if (updatedCell) {
          updatedCell.dataset.sort = ''
          row.append(updatedCell)
        }
        const scoreCell = scoreTh ? createElement('td', { textContent: '-', className: 'numeric' }) : null
        const averageCell = averageTh ? createElement('td', { textContent: '-', className: 'numeric' }) : null
        const perDollarCell = perDollarTh ? createElement('td', { textContent: '-', className: 'numeric' }) : null
        if (scoreCell) {
          scoreCell.dataset.sort = ''
          averageCell.dataset.sort = ''
          perDollarCell.dataset.sort = ''
          row.append(averageCell, scoreCell, perDollarCell)
          for (const metric of benchmarkMetrics) {
            row.append(createElement('td', { textContent: '-', className: 'numeric' }))
          }
        }
        const combinedScoreCell = createElement('td', { textContent: '-', className: 'numeric' })
        combinedScoreCell.dataset.sort = ''
        row.append(combinedScoreCell)
        return { row, cell, updatedCell, releaseDate: '', scoreCell, averageCell, perDollarCell, combinedScoreCell,
          intelligenceScore: null, slug: null, ids: readRowIds(row) }
      })
    $$('.empty-row > td[colspan]', table).forEach(cell =>
      cell.colSpan += sortableHeaders.filter(header => !thCells.includes(header)).length
    )

    const defaultWeights = [0.5, 1, 0, 0.1]
    const factGrid = $('dl.fact-grid') ?? createElement('dl', { className: 'fact-grid blend-score-controls' })
    const controls = scoreTh && factGrid
    const sliders = []
    const priceCapControl = {}
    const effortToggle = createElement('input', { type: 'checkbox' })
    const highlightInput = createElement('input', {
      id: 'blend-highlight-models',
      type: 'text',
      className: 'blend-highlight-input mono',
      placeholder: 'gpt-6-astra, claude-fable-5.1',
      autocomplete: 'off',
      spellcheck: false,
      ariaLabel: 'Comma-separated model IDs to highlight',
      value: readHighlightModels()
    })
    const onlyHighlightedToggle = createElement('input', {
      id: 'blend-only-highlighted',
      type: 'checkbox'
    })
    const emptyMessage = createElement('p', {
      className: 'empty-message blend-highlight-empty',
      textContent: 'No highlighted models in this table.',
      hidden: true
    })
    const effortCheckboxes = new Map()
    let effortRows = []

    function updateEmptyMessage() {
      const activeEntries = effortToggle.checked ? effortRows : releaseCells
      const hasVisibleRows = activeEntries.some(({ row }) => isVisibleRow(row))
      const showHighlightEmpty = onlyHighlightedToggle.checked && !hasVisibleRows
      const showEffortEmpty = !onlyHighlightedToggle.checked && effortToggle.checked && !hasVisibleRows
        && releaseCells.some(({ row }) => !row.hidden)
      emptyMessage.hidden = !showHighlightEmpty && !showEffortEmpty
      if (!emptyMessage.hidden) {
        emptyMessage.textContent = showHighlightEmpty
          ? 'No highlighted models in this table.'
          : 'No models match the selected effort filters.'
      }
    }

    function applyRowHighlights() {
      const tokens = highlightInput.value.split(',').map(normalizeHighlightId).filter(Boolean)
      const highlighted = new Set()
      for (const token of tokens) {
        let matched = false
        for (const entry of releaseCells) {
          if (matchesModelToken(entry.ids.direct, token)) {
            highlighted.add(entry)
            matched = true
          }
        }
        if (matched) continue
        for (const entry of releaseCells) {
          if (matchesModelToken(entry.ids.fallback, token)) highlighted.add(entry)
        }
      }
      const onlyHighlighted = onlyHighlightedToggle.checked
      for (const entry of releaseCells) {
        const isHighlighted = highlighted.has(entry)
        setClass(entry.row, 'blend-highlighted', isHighlighted && !onlyHighlighted)
        setClass(entry.row, 'blend-highlight-hidden', onlyHighlighted && !isHighlighted)
      }
      for (const entry of effortRows) {
        const isHighlighted = highlighted.has(entry.source)
        setClass(entry.row, 'blend-highlighted', isHighlighted && !onlyHighlighted)
        setClass(entry.row, 'blend-highlight-hidden', onlyHighlighted && !isHighlighted)
      }
      updateEmptyMessage()
      highlightAdjacentRows()
    }

    function updateScoreRanking() {
      setSortDirection(combinedScoreTh, 'descending')
      showCombinedScores()
    }

    if (controls && window.location.pathname !== '/') {
      const weights = createElement('dd')
      const weightControls = [
        ['blend-intelligence-weight', 'Intelligence weight',
          'Intelligence Index (average across efforts; the single effort in effort view) averaged 50/50 with the Arena average (Code, Text, Agent Capability) where available, each scaled across scored models'],
        ['blend-price-penalty', 'Price weight',
          '30% Blend, 70% Benchmark Cost per Task (Blend only where no cost per task)'],
        ['blend-release-weight', 'Release weight'],
        ['blend-tps-weight', 'TPS weight']
      ]
      weightControls.forEach(([id, label, title], index) => {
        const slider = createElement('input', {
          id,
          type: 'range',
          min: '0',
          max: '1',
          step: '0.1',
          value: String(defaultWeights[index])
        })
        slider.addEventListener('input', updateScoreRanking)
        const labelElement = createElement('label', { htmlFor: id, className: 'mono', title: title ?? '' })
        sliders.push({ slider, label, labelElement })
        weights.append(createElement('div', {}, [
          labelElement,
          createElement('br'),
          slider
        ]))
      })
      const priceCapLabel = createElement('label', {
        htmlFor: 'blend-price-cap',
        className: 'mono',
        title: 'Percent of the highest Blend price on the page. Models above the cap are excluded'
      })
      const priceCapSlider = createElement('input', {
        id: 'blend-price-cap',
        type: 'range',
        min: '0',
        max: '100',
        step: String(priceCapStep),
        value: '100'
      })
      priceCapSlider.addEventListener('input', updateScoreRanking)
      priceCapControl.slider = priceCapSlider
      priceCapControl.label = priceCapLabel
      weights.children[1].after(createElement('div', {}, [priceCapLabel, createElement('br'), priceCapSlider]))
      controls.append(createElement('div', { className: 'blend-score-weights' }, [
        createElement('dt', { textContent: 'Score weights' }),
        weights
      ]))
      document.head.append(
        createElement('style', { textContent: '.blend-score-weights { grid-row: span 2; }' })
      )
    }
    if (controls) {
      const effortFilters = ['Other', ...intelligenceEfforts.filter(effort => effort !== 'Reasoning')]
      const savedEfforts = readSelectedEfforts()
      const effortOptions = createElement(
        'div',
        { className: 'blend-effort-options', hidden: true },
        effortFilters.map(effort => {
          const checkbox = createElement('input', {
            type: 'checkbox',
            checked: savedEfforts ? savedEfforts.has(effort) : true
          })
          checkbox.dataset.effort = effort
          effortCheckboxes.set(effort, checkbox)
          return createElement('label', {}, [checkbox, ` ${effort}`])
        })
      )
      controls.append(createElement('div', {}, [
        createElement('dt', { textContent: 'Model rows' }),
        createElement('dd', { className: 'blend-model-rows' }, [
          createElement('label', {}, [effortToggle, ' By effort']),
          effortOptions
        ])
      ]))
      for (const [label, value] of removedFacts) {
        controls.append(createElement('div', {}, [
          createElement('dt', { textContent: label }),
          createElement('dd', { textContent: value })
        ]))
      }
      const addedHeaders = [blendTh, releasedTh, updatedTh, scoreTh, averageTh, perDollarTh,
        ...benchmarkMetrics.map(({ header }) => header), combinedScoreTh].filter(Boolean)
      const copyButton = createElement('button', { type: 'button', textContent: 'Copy', className: 'blend-copy' })
      copyButton.addEventListener('click', () => {
        const incompleteRows = $$('tbody > tr', table).filter(row =>
          isVisibleRow(row)
          && addedHeaders.some(header => row.cells[header.cellIndex]?.textContent.trim() === '-')
        )
        const headers = $$('thead > tr > th', table)
        navigator.clipboard.writeText(
          JSON.stringify(
            incompleteRows.map(row =>
              Object.fromEntries(
                headers.flatMap((header, index) =>
                  header === combinedScoreTh ? [] : [[headerName(header), row.cells[index]?.textContent.trim()]]
                )
              )
            ),
            null,
            2
          )
        )
      })
      document.head.append(
        createElement('style', { textContent: `.blend-copy {
  color: var(--color-text);
  background-color: var(--color-surface);
  text-decoration: none;
  border-radius: .25rem;
  padding: .375rem .5rem;
  cursor: pointer;
  border: 0;
}
.blend-copy:active { color: var(--color-text-secondary); }` })
      )
      if (debug) {
        controls.append(createElement('div', {}, [
          createElement('dt', { textContent: 'Incomplete rows' }),
          createElement('dd', {}, [copyButton])
        ]))
      }
      const updateEffortRows = () => {
        effortOptions.hidden = !effortToggle.checked
        renderEffortRows()
        showCombinedScores()
        const sortedHeader = [...thCells, ...sortableHeaders].find(header => header.hasAttribute('aria-sort'))
        if (sortedHeader && sortedHeader !== combinedScoreTh) {
          sortRows(sortedHeader, sortedHeader.getAttribute('aria-sort'))
        }
      }
      effortToggle.addEventListener('change', updateEffortRows)
      for (const checkbox of effortCheckboxes.values()) {
        checkbox.addEventListener('change', () => {
          saveSelectedEfforts(
            [...effortCheckboxes.entries()].filter(([, input]) => input.checked).map(([effort]) => effort)
          )
          updateEffortRows()
        })
      }
      document.head.append(
        createElement('style', { textContent: `.blend-effort-source { display: none !important; }
.blend-model-rows {
  display: flex;
  flex-direction: column;
  gap: .375rem;
}
.blend-effort-options:not([hidden]) {
  display: flex;
  flex-wrap: wrap;
  gap: .25rem .625rem;
}
.blend-effort-options label {
  display: inline-flex;
  align-items: center;
  gap: .25rem;
  white-space: nowrap;
}` })
      )
    }
    const visibilityObserver = new MutationObserver(() => {
      for (const { row, sourceRow } of effortRows) row.hidden = sourceRow.hidden
      updateEmptyMessage()
      highlightAdjacentRows()
    })
    for (const { row } of releaseCells) visibilityObserver.observe(row, { attributeFilter: ['hidden'] })
    factGrid.append(createElement('div', {}, [
      createElement('dt', { textContent: 'Highlight/Filter models' }),
      createElement('dd', { className: 'blend-highlight-controls' }, [
        highlightInput,
        createElement('label', {}, [onlyHighlightedToggle, ' Only highlighted'])
      ])
    ]))
    const stickyToggle = createElement('input', { type: 'checkbox', checked: readStickyModelColumn() })
    const applyStickyModelColumn = () => {
      table.classList.toggle('blend-sticky-model', stickyToggle.checked)
      saveStickyModelColumn(stickyToggle.checked)
    }
    stickyToggle.addEventListener('change', applyStickyModelColumn)
    applyStickyModelColumn()
    factGrid.append(createElement('div', {}, [
      createElement('dt', { textContent: 'Sticky model column' }),
      createElement('dd', {}, [createElement('label', {}, [stickyToggle, ' Sticky'])])
    ]))
    if (!factGrid.isConnected) table.parentElement?.before(factGrid)
    table.parentElement?.after(emptyMessage)
    document.head.append(
      createElement('style', { textContent: `.blend-highlight-controls {
  display: flex;
  flex-direction: column;
  gap: .375rem;
}
.blend-highlight-input {
  width: 100%;
  min-width: 0;
  color: var(--color-text);
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: .25rem;
  padding: .25rem .375rem;
  font-size: .8125rem;
  line-height: 1.25;
}
.blend-highlight-input:focus {
  border-color: var(--color-brand);
  outline: none;
}
.blend-highlight-input::placeholder { color: var(--color-text-tertiary); }
.blend-highlight-hidden { display: none !important; }
.blend-highlight-empty:not([hidden]) {
  display: block;
  padding: .875rem .75rem 1rem;
}
table tbody tr.blend-highlighted > th,
table tbody tr.blend-highlighted > td {
  background-color: color-mix(in srgb, var(--color-brand) 14%, var(--color-background));
}
table tbody tr.blend-highlighted:hover > th,
table tbody tr.blend-highlighted:hover > td {
  background-color: color-mix(in srgb, var(--color-brand) 22%, var(--color-background));
}
table tbody tr.blend-highlighted > :first-child { box-shadow: inset 3px 0 0 var(--color-brand); }
table:not(.blend-sticky-model) tbody > tr > :first-child { position: static !important; }
table:not(.blend-sticky-model) thead > tr > :first-child { left: auto !important; }` })
    )
    highlightInput.addEventListener('input', () => {
      saveHighlightModels(highlightInput.value)
      applyRowHighlights()
    })
    onlyHighlightedToggle.addEventListener('change', applyRowHighlights)
    applyRowHighlights()

    function showIntelligence({ row, scoreCell, perDollarCell, intelligenceScore }) {
      scoreCell.textContent = intelligenceScore.text
      scoreCell.title = intelligenceScore.title
      scoreCell.dataset.sort = intelligenceScore.value
      const price = Number(row.cells[blendTh.cellIndex]?.dataset.sort || NaN)
      const perDollar = intelligenceScore.blended / price
      const valid = Number.isFinite(perDollar) && price > 0
      perDollarCell.textContent = valid
        ? `${perDollar.toFixed(1)}${intelligenceScore.fallback || intelligenceScore.estimated ? '*' : ''}`
        : '-'
      perDollarCell.dataset.sort = valid ? String(perDollar) : ''
      for (const { key, header } of benchmarkMetrics) {
        const cell = row.cells[header.cellIndex]
        const value = intelligenceScore[key]
        cell.dataset.sort = Number.isFinite(value) ? String(value) : ''
        cell.textContent = !Number.isFinite(value)
          ? '-'
          : key === 'tps'
          ? String(Math.ceil(value))
          : arenaKeys.includes(key)
          ? String(Math.round(value))
          : currency.format(value)
      }
    }

    function renderEffortRows() {
      if (!scoreTh) return
      for (const { row } of effortRows) {
        displayedPrices.delete(row.cells[blendTh.cellIndex])
        row.remove()
      }
      effortRows = []
      displayedModelNames.clear()
      const byEffort = effortToggle.checked
      averageTh.hidden = byEffort
      const scoreButton = $('button', scoreTh)
      scoreButton.firstChild.textContent = byEffort ? 'Intelligence' : 'Peak Intelligence'
      scoreButton.title = byEffort
        ? 'Measured Artificial Analysis Intelligence Index for this effort'
        : intelligenceTitle
      for (const source of releaseCells) {
        const { row: sourceRow, intelligenceScore, slug } = source
        sourceRow.cells[averageTh.cellIndex].hidden = byEffort
        sourceRow.classList.remove('blend-effort-source')
        if (!byEffort) continue
        for (const entry of intelligenceScore?.entries ?? []) {
          const filterKey = effortCheckboxes.has(entry.effort) ? entry.effort : 'Other'
          if (effortCheckboxes.get(filterKey)?.checked === false) continue
          const row = sourceRow.cloneNode(true)
          const effort = entry.effort ?? 'Effort not specified'
          const modelName = $('a[href^="/models/"]', row) ?? row.cells[0].firstElementChild ?? row.cells[0]
          const baseName = modelName.textContent.trim()
          const nameText = createElement('span', { textContent: baseName })
          modelName.textContent = ''
          modelName.append(nameText, ` (${effort})`)
          displayedModelNames.set(row, { key: baseName, element: nameText, hue: entry.hue })
          const copyButton = $('[data-copy-value]', row)
          copyButton?.addEventListener('click', event => {
            event.stopPropagation()
            $('[data-copy-value]', sourceRow)?.click()
          })
          const blendCell = row.cells[blendTh.cellIndex]
          const price = displayedPrices.get(sourceRow.cells[blendTh.cellIndex])?.key
          if (price) displayedPrices.set(blendCell, { key: price, element: blendCell.firstElementChild })
          const effortRow = {
            row,
            sourceRow,
            source,
            cell: releasedTh ? row.cells[releasedTh.cellIndex] : null,
            releaseDate: source.releaseDate,
            scoreCell: row.cells[scoreTh.cellIndex],
            perDollarCell: row.cells[perDollarTh.cellIndex],
            combinedScoreCell: row.cells[combinedScoreTh.cellIndex],
            intelligenceScore: getIntelligenceScore(() => [entry], slug)
          }
          showIntelligence(effortRow)
          sourceRow.before(row)
          effortRows.push(effortRow)
        }
        sourceRow.classList.add('blend-effort-source')
      }
      applyRowHighlights()
    }

    function showCombinedScores() {
      const weights = sliders.length ? sliders.map(({ slider }) => Number(slider.value)) : defaultWeights
      const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
      const normalizedWeights = totalWeight > 0
        ? weights.map(weight => weight / totalWeight)
        : [1 / 3, 1 / 3, 1 / 3, 0]
      if (sliders.length) {
        const quarterWeights = normalizedWeights.map(weight => weight * 400)
        const quarters = quarterWeights.map(Math.floor)
        const remaining = 400 - quarters.reduce((sum, weight) => sum + weight, 0)
        const remainderOrder = quarters.map((_, index) => index).sort((a, b) =>
          (quarterWeights[b] - quarters[b]) - (quarterWeights[a] - quarters[a])
        )
        for (const index of remainderOrder.slice(0, remaining)) quarters[index]++
        sliders.forEach(({ label, labelElement }, index) => {
          labelElement.textContent = `${label} (${quarters[index] / 4}%)`
        })
      }
      const now = Date.now()
      const day = 86_400_000
      const activeRows = effortToggle.checked ? effortRows : releaseCells
      const blendPrices = activeRows
        .map(({ row }) => Number(row.cells[blendTh.cellIndex]?.dataset.sort || NaN))
        .filter(price => Number.isFinite(price) && price >= 0)
      const maximumBlendPrice = Math.max(0, ...blendPrices)
      const priceCapPercent = Number(priceCapControl.slider?.value ?? 100)
      const priceCap = priceCapPercent >= 100 ? Infinity : maximumBlendPrice * priceCapPercent / 100
      if (priceCapControl.label) {
        priceCapControl.label.textContent = Number.isFinite(priceCap)
          ? `Max blend price ($${priceCap.toFixed(2)})`
          : 'Max blend price (none)'
      }
      const inputs = activeRows.flatMap(({ row, cell, releaseDate, intelligenceScore, combinedScoreCell }) => {
        const price = Number(row.cells[blendTh.cellIndex]?.dataset.sort || NaN)
        const quality = Number(
          (effortToggle.checked ? intelligenceScore?.value : intelligenceScore?.average)
            || intelligenceScore?.arenaIndex || NaN
        )
        const aboveCap = price > priceCap
        if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quality) || aboveCap) {
          combinedScoreCell.textContent = '-'
          combinedScoreCell.title = ''
          combinedScoreCell.dataset.sort = ''
          return []
        }
        return [{
          price,
          quality,
          releasedAt: Date.parse(releaseDate || cell?.dataset.sort),
          intelligenceScore,
          combinedScoreCell
        }]
      })

      if (inputs.length) {
        const qualities = inputs.map(({ quality }) => quality)
        const minimumQuality = Math.min(...qualities)
        const maximumQuality = Math.max(...qualities)
        inputs.sort((a, b) => a.price - b.price || b.quality - a.quality)
        const minimumCost = Math.log(inputs[0].price + 0.01)
        const maximumCost = Math.log(inputs.at(-1).price + 0.01)
        const scale = (value, min, max) => min === max ? 1 : (value - min) / (max - min)
        const arenaValues = inputs.map(({ intelligenceScore }) => intelligenceScore.arena).filter(Number.isFinite)
        const [minimumArena, maximumArena] = [Math.min(...arenaValues), Math.max(...arenaValues)]
        const qualityScoreOf = ({ quality, intelligenceScore }) => {
          const intelligence = scale(quality, minimumQuality, maximumQuality)
          if (!Number.isFinite(intelligenceScore.arena)) return intelligence
          return (intelligence + scale(intelligenceScore.arena, minimumArena, maximumArena)) / 2
        }
        const scoreMetrics = benchmarkMetrics
        const metricRanges = scoreMetrics.map(({ key }) => {
          const values = inputs.map(({ intelligenceScore }) => intelligenceScore[key]).filter(Number.isFinite)
          return [Math.min(...values), Math.max(...values)]
        })
        let bestQualityScore = -Infinity
        let frontierPrice
        for (const { price, quality, releasedAt, intelligenceScore, combinedScoreCell } of inputs) {
          const qualityScore = qualityScoreOf({ quality, intelligenceScore })
          if (qualityScore > bestQualityScore) {
            bestQualityScore = qualityScore
            frontierPrice = price
          }
          const frontier = qualityScore === bestQualityScore && price === frontierPrice
          const costScore = scale(-Math.log(price + 0.01), -maximumCost, -minimumCost)
          const ageDays = Math.max(0, now - releasedAt) / day
          const recencyScore = Number.isFinite(ageDays) ? 2 ** (-ageDays / 180) : 0
          const metricScores = scoreMetrics.map(({ key }, index) => {
            const value = intelligenceScore[key]
            if (!Number.isFinite(value)) return NaN
            const [min, max] = metricRanges[index]
            return ['tps', ...arenaKeys].includes(key) ? scale(value, min, max) : scale(-value, -max, -min)
          })
          const [tpsScore, taskCostScore] = metricScores
          const taskWeight = Number.isFinite(taskCostScore) ? 0.7 : 0
          const priceScore = (1 - taskWeight) * costScore + taskWeight * (taskCostScore || 0)
          const components = [qualityScore, priceScore, recencyScore, tpsScore]
          let weightedScore = 0
          let availableWeight = 0
          components.forEach((value, index) => {
            if (!Number.isFinite(value)) return
            weightedScore += value * normalizedWeights[index]
            availableWeight += normalizedWeights[index]
          })
          if (availableWeight === 0) {
            combinedScoreCell.textContent = '-'
            combinedScoreCell.title = 'No data for the selected score weights'
            combinedScoreCell.dataset.sort = ''
            continue
          }
          const score = Math.min(1, weightedScore / availableWeight)
          const marker = intelligenceScore.fallback || intelligenceScore.estimated ? '*' : ''
          combinedScoreCell.textContent = `${scoreFormatter.format(score)}${marker}${frontier ? ' ◆' : ''}`
          combinedScoreCell.title = [
            `Intelligence ${scoreFormatter.format(qualityScore)} · Price ${scoreFormatter.format(priceScore)} (Blend ${
              scoreFormatter.format(costScore)
            }) · Release ${scoreFormatter.format(recencyScore)}`,
            ...scoreMetrics.map(({ label }, index) => {
              const value = metricScores[index]
              return `${label} ${Number.isFinite(value) ? scoreFormatter.format(value) : 'unavailable'}`
            }),
            `${effortToggle.checked ? 'Intelligence' : 'Average Intelligence'}: ${
              quality.toFixed(1)
            }${marker} · ${intelligenceScore.title}`,
            intelligenceScore.fallback && `Fallback score from ${intelligenceScore.matchedSlug}`,
            intelligenceScore.estimated && 'Arena estimate: no Intelligence Index',
            frontier && 'Pareto frontier: no model is at least as intelligent and as cheap, with one metric better'
          ].filter(Boolean).join(' · ')
          combinedScoreCell.dataset.sort = score.toFixed(3)
        }
      }
      const direction = combinedScoreTh.getAttribute('aria-sort')
      if (direction) sortRows(combinedScoreTh, direction)
    }

    if (controls) showCombinedScores()

    const modelRows = loadModelMetadata()
      .then(providers => {
        const dates = new Map()
        const updates = new Map()
        const canonicalIds = new Map()
        const names = new Map()
        Object.entries(providers).forEach(([providerId, provider]) => {
          Object.values(provider.models).forEach(model => {
            const providerModel = `${providerId}/${model.id}`
            dates.set(providerModel, model.release_date)
            updates.set(providerModel, model.last_updated)
            names.set(providerModel, model.name)
            if (model.canonical_model_id) canonicalIds.set(providerModel, model.canonical_model_id)
            if (model.canonical_model_id && model.release_date) {
              dates.set(model.canonical_model_id, model.release_date)
            }
            if (model.canonical_model_id && model.last_updated) {
              updates.set(model.canonical_model_id, model.last_updated)
            }
          })
        })
        const rowsWithMetadata = releaseCells.map(releaseRow => {
          const { row, cell, updatedCell } = releaseRow
          const providerModel = $('[data-copy-value]', row)?.dataset.copyValue
          const modelLink = $('a[href^="/models/"]', row)?.getAttribute('href')
          const linkedModel = modelLink?.replace(/^\/models\//, '').replace(/\/$/, '')
          const canonicalId = canonicalIds.get(providerModel) ?? linkedModel ?? (detailSlug ? undefined : providerModel)
          releaseRow.ids = readRowIds(row, canonicalId)
          const date = dates.get(providerModel) ?? dates.get(linkedModel)
          releaseRow.releaseDate = date || ''
          if (cell) {
            cell.textContent = date || '-'
            cell.dataset.sort = date || ''
          }
          const updated = updates.get(providerModel) ?? updates.get(linkedModel)
          if (updatedCell) {
            updatedCell.textContent = updated || '-'
            updatedCell.dataset.sort = updated || ''
          }
          return { releaseRow, name: names.get(providerModel) ?? names.get(linkedModel), canonicalId }
        })
        applyRowHighlights()
        return rowsWithMetadata
      })
      .catch(error => {
        console.warn('[Blend] Could not load model metadata:', error)
        return []
      })

    loadScores(async findScore => {
      for (const { releaseRow, canonicalId, name } of await modelRows) {
        const slug = canonicalId?.split('/').at(-1) ?? detailSlug
        const intelligenceScore = getIntelligenceScore(findScore, slug, name)
        releaseRow.intelligenceScore = intelligenceScore
        releaseRow.slug = slug
        const { scoreCell, averageCell } = releaseRow
        if (scoreCell) {
          showIntelligence(releaseRow)
          averageCell.textContent = intelligenceScore.averageText
          averageCell.title = intelligenceScore.averageCoverage
          averageCell.dataset.sort = intelligenceScore.average
        }
      }
      if (effortToggle.checked) renderEffortRows()
      for (const header of [updatedTh, scoreTh, averageTh, perDollarTh,
        ...benchmarkMetrics.map(({ header }) => header)])
      {
        const direction = header?.getAttribute('aria-sort')
        if (direction) sortRows(header, direction)
      }
      showCombinedScores()
    })
  }

  document.head.append(createElement('style', {
    textContent: 'section.detail-header, dl.fact-grid { position: sticky; left: 0; }'
  }))
  if (detailSlug) waitForElement('dl.fact-grid:not(.blend-score-controls)', showDetailScore)
  waitForElement('.table-wrap > table', main)
})()
