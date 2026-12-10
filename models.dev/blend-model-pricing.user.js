// ==UserScript==
// @name        Blend Model Pricing
// @namespace   shiftgeist
// @icon        https://www.google.com/s2/favicons?sz=64&domain=models.dev
// @version     0.0.5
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
  const scoreCacheVersion = 2
  const scoreRefreshInterval = 24 * 60 * 60 * 1000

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
      return JSON.parse(window.localStorage.getItem(scoreCacheKey)) ?? {}
    } catch {
      return {}
    }
  }

  async function refreshScoreCache() {
    return navigator.locks.request(scoreCacheKey, async () => {
      const cache = readScoreCache()
      const lastAttempt = Date.now()
      if (cache.version === scoreCacheVersion && lastAttempt - (cache.lastAttempt ?? 0) < scoreRefreshInterval) {
        return cache
      }

      const attempt = { version: scoreCacheVersion, lastAttempt }
      window.localStorage.setItem(scoreCacheKey, JSON.stringify({ ...cache, ...attempt }))
      const response = await fetch(scoreSource, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) throw new Error(`Score feed returned HTTP ${response.status}`)
      const { models } = await response.json()
      if (!Array.isArray(models) || !models.length) throw new Error('Invalid score feed')
      const scores = models.map(({ slug, evaluations, release_date }) => {
        if (typeof slug !== 'string' || !slug) throw new Error('Missing model slug in score feed')
        const score = evaluations?.artificial_analysis_intelligence_index
        return [slug, Number.isFinite(score) ? score : null, release_date ?? null]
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
    const scoresBySlug = new Map()
    for (const [slug, score, releaseDate] of scores) {
      const key = normalizeModelSlug(slug)
      const entry = Number.isFinite(score) ? { slug, score, releaseDate } : null
      scoresBySlug.set(key, scoresBySlug.has(key) ? null : entry)
    }
    const fallbacks = [...scoresBySlug.values()]
      .filter(entry => typeof entry?.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.releaseDate))
      .sort((a, b) =>
        b.releaseDate.localeCompare(a.releaseDate) || a.slug.length - b.slug.length || a.slug.localeCompare(b.slug)
      )

    return slug => {
      if (!slug) return
      const prefix = `${scoreMatchSlug(slug)}-`
      return scoresBySlug.get(normalizeModelSlug(slug))
        ?? fallbacks.find(entry => scoreMatchSlug(entry.slug).startsWith(prefix))
    }
  }

  function main(table) {
    log('Target element found:', table)

    const thCells = $$('thead > tr > th', table)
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
    thCells.at(-1).after(releasedTh)
    const scoreTh = createElement('th', { scope: 'col', className: 'sortable' })
    scoreTh.dataset.type = 'number'
    const scoreIndicator = createElement('span', { className: 'sort-indicator' })
    scoreIndicator.setAttribute('aria-hidden', 'true')
    scoreTh.append(
      createElement('button', { type: 'button', className: 'sort-button' }, ['Intelligence Index', scoreIndicator])
    )
    releasedTh.after(scoreTh)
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
    }

    const sortableHeaders = [blendTh, ...thCells.slice(thCells.indexOf(priceCellTh) + 1), releasedTh, scoreTh]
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

    const priceCounts = new Map()
    const blendedPrices = priceCells.map(cell => {
      const parsed = parsePrices(cell.textContent)
      log('parsed', parsed)

      const blended = parsed.length === 2 && parsed.every(Number.isFinite) ? blend(parsed) : NaN
      log('combined', blended)

      const price = Number.isFinite(blended) ? currency.format(blended) : '-'
      if (price !== '-') priceCounts.set(price, (priceCounts.get(price) ?? 0) + 1)
      return { cell, blended, price }
    })

    const tieHues = new Map()
    blendedPrices.forEach(({ cell, blended, price }) => {
      const count = priceCounts.get(price) ?? 0
      log('format', price)

      const blendTd = createElement('td', { className: 'numeric' })
      if (count > 1) {
        const hue = tieHues.get(price) ?? (tieHues.size * 137.508) % 360
        tieHues.set(price, hue)
        const dollarSign = createElement('span', { textContent: '$' })
        dollarSign.style.color = `oklch(55% 0.18 ${hue})`
        blendTd.append(dollarSign, price.slice(1))
      } else {
        blendTd.textContent = price
      }
      blendTd.dataset.sort = Number.isFinite(blended) ? String(blended) : ''
      if (cell.dataset.sort !== undefined) cell.dataset.originalSort = cell.dataset.sort
      cell.dataset.sort = blendTd.dataset.sort

      cell.after(blendTd)
    })
    const releaseCells = $$('tbody > tr', table)
      .filter(row => !row.classList.contains('empty-row'))
      .map(row => {
        const cell = createElement('td', { textContent: '-' })
        cell.dataset.sort = ''
        const scoreCell = createElement('td', { textContent: '-', className: 'numeric' })
        scoreCell.dataset.sort = ''
        row.append(cell, scoreCell)
        return { row, cell, scoreCell }
      })
    $$('.empty-row > td[colspan]', table).forEach(cell => cell.colSpan += 3)

    const modelRows = fetch('/api.json')
      .then(response => {
        if (!response.ok) throw new Error(`Model metadata request failed: ${response.status}`)
        return response.json()
      })
      .then(providers => {
        const dates = new Map()
        const canonicalIds = new Map()
        Object.entries(providers).forEach(([providerId, provider]) => {
          Object.values(provider.models).forEach(model => {
            const providerModel = `${providerId}/${model.id}`
            dates.set(providerModel, model.release_date)
            if (model.canonical_model_id) canonicalIds.set(providerModel, model.canonical_model_id)
            if (model.canonical_model_id && model.release_date) {
              dates.set(model.canonical_model_id, model.release_date)
            }
          })
        })
        return releaseCells.map(({ row, cell, scoreCell }) => {
          const providerModel = $('[data-copy-value]', row)?.dataset.copyValue
          const modelLink = $('a[href^="/models/"]', row)?.getAttribute('href')
          const linkedModel = modelLink?.replace(/^\/models\//, '').replace(/\/$/, '')
          const date = dates.get(providerModel) ?? dates.get(linkedModel)
          cell.textContent = date || '-'
          cell.dataset.sort = date || ''
          return { scoreCell, canonicalId: canonicalIds.get(providerModel) ?? linkedModel }
        })
      })
      .catch(error => {
        console.warn('[Blend] Could not load model metadata:', error)
        return []
      })

    async function showScores(cache) {
      const findScore = lookupScores(cache.scores ?? [])
      for (const { scoreCell, canonicalId } of await modelRows) {
        const slug = canonicalId?.split('/').at(-1)
        const entry = findScore(slug)
        const value = entry ? String(entry.score) : ''
        const fallback = entry && normalizeModelSlug(entry.slug) !== normalizeModelSlug(slug)
        scoreCell.textContent = fallback ? `${value}*` : value || '-'
        scoreCell.title = fallback ? `Fallback score from ${entry.slug}` : ''
        scoreCell.dataset.sort = value
      }
      const direction = scoreTh.getAttribute('aria-sort')
      if (direction) sortRows(scoreTh, direction)
    }

    showScores(readScoreCache())
      .then(refreshScoreCache)
      .then(showScores)
      .catch(error => console.warn('[Blend] Could not update Intelligence Index:', error))
  }

  waitForElement('.table-wrap > table', main)
})()
