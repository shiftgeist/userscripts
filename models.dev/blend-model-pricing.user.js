// ==UserScript==
// @name        Blend Model Pricing
// @namespace   shiftgeist
// @icon        https://www.google.com/s2/favicons?sz=64&domain=models.dev
// @version     0.0.7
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
  const scoreSource = 'https://raw.githubusercontent.com/garo-pro/aa-leaderboards/refs/heads/main/internal/llms.json'
  const scoreCacheKey = 'blend-model-pricing:artificial-analysis'
  const scoreCacheVersion = typeof GM_info === 'undefined' ? null : GM_info.script.version
  const scoreRefreshInterval = 24 * 60 * 60 * 1000
  const intelligenceEfforts = ['Non-reasoning', 'Reasoning', 'Low', 'Medium', 'High', 'Xhigh', 'Max']
  const intelligenceTitle = 'Highest measured Artificial Analysis Intelligence Index'
  const averageTitle = 'Mean across scored efforts; coverage shown on hover'
  const detailSlug = /^\/models\/[^/]+\/([^/]+)\/?$/.exec(window.location.pathname)?.[1]
  let scoreRefresh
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
      if (age >= 0 && age < refreshInterval) return await cached.json()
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

  function readScoreCache() {
    try {
      const cache = JSON.parse(window.localStorage.getItem(scoreCacheKey))
      return cache?.version === scoreCacheVersion && cache.includesNames ? cache : {}
    } catch {
      return {}
    }
  }

  async function refreshScoreCache() {
    return navigator.locks.request(scoreCacheKey, async () => {
      const cache = readScoreCache()
      const lastAttempt = Date.now()
      if (lastAttempt - (cache.lastAttempt ?? 0) < scoreRefreshInterval) {
        return cache
      }

      const attempt = { version: scoreCacheVersion, includesNames: true, lastAttempt }
      window.localStorage.setItem(scoreCacheKey, JSON.stringify({ ...cache, ...attempt }))
      const response = await fetch(scoreSource, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) throw new Error(`Score feed returned HTTP ${response.status}`)
      const { models } = await response.json()
      if (!Array.isArray(models) || !models.length) throw new Error('Invalid score feed')
      const scores = models.map(({ slug, name, evaluations, release_date }) => {
        if (typeof slug !== 'string' || !slug) throw new Error('Missing model slug in score feed')
        const score = evaluations?.artificial_analysis_intelligence_index
        const effort = /\(([^,()]+)[^()]*\)\s*$/.exec(name)?.[1]
        return [slug, Number.isFinite(score) ? score : null, release_date ?? null, effort, name]
      })

      const updated = { ...attempt, scores }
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
    for (const [slug, score, releaseDate, effort, name] of scores) {
      if (!Number.isFinite(score) || (effort && !intelligenceEfforts.includes(effort))) continue
      const modelSlug = effort
        ? scoreMatchSlug(slug).replace(new RegExp(`-${effort.toLowerCase()}$`), '')
        : scoreMatchSlug(slug)
      const entry = { slug, score, releaseDate, effort, modelSlug }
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
      return latest ? scoresByModel.get(normalizeModelSlug(latest.modelSlug)) : []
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
    const average = entry ? entries.reduce((sum, benchmark) => sum + benchmark.score, 0) / entries.length : ''
    const averageText = entry ? `${average.toFixed(1)}${marker}` : '-'
    const averageCoverage = entry ? coverage : ''
    return { value, title, text, fallback, matchedSlug: entry?.slug, average, averageText, averageCoverage }
  }

  async function loadScores(showScores) {
    try {
      await showScores(lookupScores(readScoreCache().scores ?? []))
      scoreRefresh ??= refreshScoreCache().then(cache => lookupScores(cache.scores ?? []))
      await showScores(await scoreRefresh)
    } catch (error) {
      console.warn('[Blend] Could not update Intelligence Index:', error)
    }
  }

  function showDetailScore(grid) {
    const facts = $$('dt', grid)
    const released = facts.find(term => term.textContent.trim() === 'Release')?.nextElementSibling
    const updated = facts.find(term => term.textContent.trim() === 'Updated')?.nextElementSibling
    highlightUpdated(released, updated)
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
    const averageValue = createElement('dd', { textContent: '-' })
    grid.append(
      createElement('div', {}, [createElement('dt', { textContent: 'Avg Intelligence', title: averageTitle }),
        averageValue])
    )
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

  function main(table) {
    log('Target element found:', table)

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
    const releasedTh = createElement('th', { scope: 'col', className: 'sortable' })
    const releasedIndicator = createElement('span', { className: 'sort-indicator' })
    releasedIndicator.setAttribute('aria-hidden', 'true')
    releasedTh.append(createElement('button', { type: 'button', className: 'sort-button' }, [
      'Released',
      releasedIndicator
    ]))
    const lastOriginalHeader = thCells.at(-1)
    const releaseAnchor = lastOriginalHeader === priceCellTh ? blendTh : lastOriginalHeader
    releaseAnchor.after(releasedTh)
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
      releasedTh.after(scoreTh)
    }
    const averageTh = scoreTh && createElement('th', { scope: 'col', className: 'sortable' })
    if (averageTh) {
      averageTh.dataset.type = 'number'
      const indicator = createElement('span', { className: 'sort-indicator' })
      indicator.setAttribute('aria-hidden', 'true')
      averageTh.append(createElement('button', { type: 'button', className: 'sort-button', title: averageTitle }, [
        'Avg Intelligence',
        indicator
      ]))
      scoreTh.after(averageTh)
    }
    const combinedScoreTh = createElement('th', { scope: 'col', className: 'sortable' })
    combinedScoreTh.dataset.type = 'number'
    const combinedScoreIndicator = createElement('span', { className: 'sort-indicator' })
    combinedScoreIndicator.setAttribute('aria-hidden', 'true')
    combinedScoreTh.append(createElement('button', {
      type: 'button',
      className: 'sort-button',
      title: 'Weighted quality, logarithmic cost, and recency. ◆ marks the Pareto frontier.'
    }, ['Score', combinedScoreIndicator]))
    const lastHeader = averageTh ?? releasedTh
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
      highlightAdjacentPrices()
    }

    const sortableHeaders = [
      blendTh,
      ...thCells.slice(thCells.indexOf(priceCellTh) + 1),
      releasedTh,
      ...(scoreTh ? [scoreTh, averageTh] : []),
      combinedScoreTh
    ]
    sortableHeaders.forEach(header => {
      const sortButton = $('button', header)
      if (!header.classList.contains('sortable') || !sortButton) return
      sortButton.addEventListener('click', event => {
        event.stopImmediatePropagation()
        const direction = header.getAttribute('aria-sort') === 'ascending'
          ? 'descending'
          : 'ascending'
        sortRows(header, direction)
        $$('.sortable', table).forEach(sortable => {
          sortable.removeAttribute('aria-sort')
          const sortIndicator = $('.sort-indicator', sortable)
          if (sortIndicator) sortIndicator.textContent = ''
        })
        header.setAttribute('aria-sort', direction)
        const sortIndicator = $('.sort-indicator', header)
        if (sortIndicator) sortIndicator.textContent = direction === 'ascending' ? '↑' : '↓'
      }, true)
    })

    const priceCells = $$(`tbody > tr > td:nth-child(${thCells.indexOf(priceCellTh) + 1})`, table)
    log('priceCells', priceCells)

    const displayedPrices = new Map()
    const tieHues = new Map()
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
        displayedPrices.set(blendTd, { price, dollarSign })
        blendTd.append(dollarSign, price.slice(1))
      } else {
        blendTd.textContent = price
      }
      blendTd.dataset.sort = Number.isFinite(blended) ? String(blended) : ''
      if (cell.dataset.sort !== undefined) cell.dataset.originalSort = cell.dataset.sort
      cell.dataset.sort = blendTd.dataset.sort

      cell.after(blendTd)
    })

    function highlightAdjacentPrices() {
      const prices = [...table.tBodies[0].rows].filter(row => !row.hidden)
        .map(row => displayedPrices.get(row.cells[blendTh.cellIndex]))
      prices.forEach((entry, index) => {
        if (!entry) return
        const { price, dollarSign } = entry
        if (prices[index - 1]?.price !== price && prices[index + 1]?.price !== price) {
          dollarSign.style.color = ''
          return
        }
        const hue = tieHues.get(price) ?? (tieHues.size * 137.508) % 360
        tieHues.set(price, hue)
        dollarSign.style.color = `oklch(55% 0.18 ${hue})`
      })
    }

    highlightAdjacentPrices()
    const releaseCells = $$('tbody > tr', table)
      .filter(row => !row.classList.contains('empty-row'))
      .map(row => {
        const cell = createElement('td', { textContent: '-' })
        cell.dataset.sort = ''
        row.append(cell)
        const scoreCell = scoreTh ? createElement('td', { textContent: '-', className: 'numeric' }) : null
        const averageCell = averageTh ? createElement('td', { textContent: '-', className: 'numeric' }) : null
        if (scoreCell) {
          scoreCell.dataset.sort = ''
          averageCell.dataset.sort = ''
          row.append(scoreCell, averageCell)
        }
        const combinedScoreCell = createElement('td', { textContent: '-', className: 'numeric' })
        combinedScoreCell.dataset.sort = ''
        row.append(combinedScoreCell)
        return { row, cell, scoreCell, averageCell, combinedScoreCell, intelligenceScore: null }
      })
    $$('.empty-row > td[colspan]', table).forEach(cell => cell.colSpan += scoreTh ? 5 : 3)

    const defaultWeights = [1, 0.5, 0.1]
    const controls = detailSlug || window.location.pathname === '/'
      ? null
      : $('dl.fact-grid') ?? createElement('dl', { className: 'fact-grid blend-score-controls' })
    const sliders = []
    if (controls) {
      const weights = createElement('dd')
      const weightControls = [
        ['blend-intelligence-weight', 'Intelligence weight'],
        ['blend-price-penalty', 'Price weight'],
        ['blend-release-weight', 'Release weight']
      ]
      weightControls.forEach(([id, label], index) => {
        const slider = createElement('input', {
          id,
          type: 'range',
          min: '0',
          max: '1',
          step: '0.1',
          value: String(defaultWeights[index])
        })
        slider.addEventListener('input', showCombinedScores)
        const labelElement = createElement('label', { htmlFor: id, className: 'mono' })
        sliders.push({ slider, label, labelElement })
        weights.append(createElement('div', {}, [
          labelElement,
          createElement('br'),
          slider
        ]))
      })
      controls.append(createElement('div', {}, [createElement('dt', { textContent: 'Score weights' }), weights]))
      if (!controls.isConnected) table.parentElement.before(controls)
    }

    function showCombinedScores() {
      const weights = sliders.length ? sliders.map(({ slider }) => Number(slider.value)) : defaultWeights
      const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
      const normalizedWeights = totalWeight > 0
        ? weights.map(weight => weight / totalWeight)
        : [1 / 3, 1 / 3, 1 / 3]
      const [qualityWeight, costWeight, recencyWeight] = normalizedWeights
      if (sliders.length) {
        const quarterWeights = normalizedWeights.map(weight => weight * 400)
        const quarters = quarterWeights.map(Math.floor)
        const remaining = 400 - quarters.reduce((sum, weight) => sum + weight, 0)
        const remainderOrder = [0, 1, 2].sort((a, b) =>
          (quarterWeights[b] - quarters[b]) - (quarterWeights[a] - quarters[a])
        )
        for (const index of remainderOrder.slice(0, remaining)) quarters[index]++
        sliders.forEach(({ label, labelElement }, index) => {
          labelElement.textContent = `${label} (${quarters[index] / 4}%)`
        })
      }
      const now = Date.now()
      const day = 86_400_000
      const inputs = releaseCells.flatMap(({ row, cell, intelligenceScore, combinedScoreCell }) => {
        const price = Number(row.cells[blendTh.cellIndex]?.dataset.sort || NaN)
        const average = intelligenceScore?.average
        const peak = Number(intelligenceScore?.value || NaN)
        if (!Number.isFinite(price) || price < 0 || !Number.isFinite(average) || !Number.isFinite(peak)) {
          combinedScoreCell.textContent = '-'
          combinedScoreCell.title = ''
          combinedScoreCell.dataset.sort = ''
          return []
        }
        const quality = 0.7 * average + 0.3 * peak
        return [{ price, quality, releasedAt: Date.parse(cell.dataset.sort), intelligenceScore, combinedScoreCell }]
      })

      if (inputs.length) {
        const qualities = inputs.map(({ quality }) => quality)
        const minimumQuality = Math.min(...qualities)
        const maximumQuality = Math.max(...qualities)
        inputs.sort((a, b) => a.price - b.price || b.quality - a.quality)
        const minimumCost = Math.log(inputs[0].price + 0.01)
        const maximumCost = Math.log(inputs.at(-1).price + 0.01)
        const scale = (value, min, max) => min === max ? 1 : (value - min) / (max - min)
        let bestQuality = -Infinity
        let frontierPrice
        for (const { price, quality, releasedAt, intelligenceScore, combinedScoreCell } of inputs) {
          if (quality > bestQuality) {
            bestQuality = quality
            frontierPrice = price
          }
          const frontier = quality === bestQuality && price === frontierPrice
          const qualityScore = scale(quality, minimumQuality, maximumQuality)
          const costScore = scale(-Math.log(price + 0.01), -maximumCost, -minimumCost)
          const ageDays = Math.max(0, now - releasedAt) / day
          const recencyScore = Number.isFinite(ageDays) ? 2 ** (-ageDays / 180) : 0
          const score = Math.min(1,
            qualityWeight * qualityScore + costWeight * costScore + recencyWeight * recencyScore)
          const marker = intelligenceScore.fallback ? '*' : ''
          combinedScoreCell.textContent = `${scoreFormatter.format(score)}${marker}${frontier ? ' ◆' : ''}`
          combinedScoreCell.title = [
            `Intelligence ${scoreFormatter.format(qualityScore)} · Price ${
              scoreFormatter.format(costScore)
            } · Release ${scoreFormatter.format(recencyScore)}`,
            `Avg Intelligence: ${intelligenceScore.averageText} · ${intelligenceScore.averageCoverage}`,
            intelligenceScore.fallback && `Fallback score from ${intelligenceScore.matchedSlug}`,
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
        const canonicalIds = new Map()
        const names = new Map()
        Object.entries(providers).forEach(([providerId, provider]) => {
          Object.values(provider.models).forEach(model => {
            const providerModel = `${providerId}/${model.id}`
            dates.set(providerModel, model.release_date)
            names.set(providerModel, model.name)
            if (model.canonical_model_id) canonicalIds.set(providerModel, model.canonical_model_id)
            if (model.canonical_model_id && model.release_date) {
              dates.set(model.canonical_model_id, model.release_date)
            }
          })
        })
        return releaseCells.map(releaseRow => {
          const { row, cell } = releaseRow
          const providerModel = $('[data-copy-value]', row)?.dataset.copyValue
          const modelLink = $('a[href^="/models/"]', row)?.getAttribute('href')
          const linkedModel = modelLink?.replace(/^\/models\//, '').replace(/\/$/, '')
          const date = dates.get(providerModel) ?? dates.get(linkedModel)
          cell.textContent = date || '-'
          cell.dataset.sort = date || ''
          return { releaseRow, name: names.get(providerModel) ?? names.get(linkedModel),
            canonicalId: canonicalIds.get(providerModel) ?? linkedModel ?? (detailSlug ? undefined : providerModel) }
        })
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
        const { scoreCell, averageCell } = releaseRow
        if (scoreCell) {
          scoreCell.textContent = intelligenceScore.text
          scoreCell.title = intelligenceScore.title
          scoreCell.dataset.sort = intelligenceScore.value
          averageCell.textContent = intelligenceScore.averageText
          averageCell.title = intelligenceScore.averageCoverage
          averageCell.dataset.sort = intelligenceScore.average
        }
      }
      for (const header of [scoreTh, averageTh]) {
        const direction = header?.getAttribute('aria-sort')
        if (direction) sortRows(header, direction)
      }
      showCombinedScores()
    })
  }

  if (detailSlug) waitForElement('dl.fact-grid:not(.blend-score-controls)', showDetailScore)
  waitForElement('.table-wrap > table', main)
})()
