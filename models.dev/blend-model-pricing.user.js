// ==UserScript==
// @name        Blend Model Pricing
// @namespace   shiftgeist
// @icon        https://www.google.com/s2/favicons?sz=64&domain=models.dev
// @version     0.0.6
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
  const intelligenceEfforts = ['Non-reasoning', 'Low', 'Medium', 'High', 'Xhigh', 'Max']
  const intelligenceTitle = 'Highest measured Artificial Analysis Intelligence Index'
  const averageTitle = 'Mean across scored efforts; coverage shown on hover'
  const detailSlug = /^\/models\/[^/]+\/([^/]+)\/?$/.exec(window.location.pathname)?.[1]
  let scoreRefresh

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
      return cache?.version === scoreCacheVersion ? cache : {}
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

      const attempt = { version: scoreCacheVersion, lastAttempt }
      window.localStorage.setItem(scoreCacheKey, JSON.stringify({ ...cache, ...attempt }))
      const response = await fetch(scoreSource, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) throw new Error(`Score feed returned HTTP ${response.status}`)
      const { models } = await response.json()
      if (!Array.isArray(models) || !models.length) throw new Error('Invalid score feed')
      const scores = models.map(({ slug, name, evaluations, release_date }) => {
        if (typeof slug !== 'string' || !slug) throw new Error('Missing model slug in score feed')
        const score = evaluations?.artificial_analysis_intelligence_index
        const effort = /\(([^,()]+)[^()]*\)\s*$/.exec(name)?.[1]
        return [slug, Number.isFinite(score) ? score : null, release_date ?? null, effort]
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
    const benchmarks = []
    for (const [slug, score, releaseDate, effort] of scores) {
      if (!Number.isFinite(score) || !intelligenceEfforts.includes(effort)) continue
      const modelSlug = scoreMatchSlug(slug).replace(new RegExp(`-${effort.toLowerCase()}$`), '')
      const entry = { slug, score, releaseDate, effort, modelSlug }
      const key = normalizeModelSlug(modelSlug)
      const variants = scoresByModel.get(key) ?? []
      variants.push(entry)
      scoresByModel.set(key, variants)
      benchmarks.push(entry)
    }

    return slug => {
      if (!slug) return []
      const modelSlug = scoreMatchSlug(slug)
      const variants = scoresByModel.get(normalizeModelSlug(modelSlug)) ?? []
      if (variants.length) return variants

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

  function getIntelligenceScore(findScore, slug) {
    const scoredEfforts = new Map()
    for (const benchmark of findScore(slug)) {
      if (benchmark.score > (scoredEfforts.get(benchmark.effort)?.score ?? -Infinity)) {
        scoredEfforts.set(benchmark.effort, benchmark)
      }
    }
    const entries = [...scoredEfforts.values()].sort((a, b) => b.score - a.score)
    const entry = entries[0]
    const value = entry ? String(entry.score) : ''
    const fallback = Boolean(entry && normalizeModelSlug(entry.modelSlug) !== normalizeModelSlug(slug))
    const title = entry ? `${entry.effort} effort${fallback ? ` · Fallback score from ${entry.slug}` : ''}` : ''
    const marker = fallback ? '*' : ''
    const text = entry ? `${value}${marker}` : '-'
    const average = entry ? entries.reduce((sum, benchmark) => sum + benchmark.score, 0) / entries.length : ''
    const averageText = entry ? `${average.toFixed(1)}${marker}` : '-'
    const averageCoverage = entry ? `Coverage ${entries.length}/${intelligenceEfforts.length} efforts` : ''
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
    loadScores(findScore => {
      const { text, title, matchedSlug, averageText, averageCoverage } = getIntelligenceScore(findScore, detailSlug)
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
      title: 'Weighted average intelligence − price penalty + value and release bonuses, scaled within this table'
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

    const defaultWeight = 0.5
    const defaultPriceWeight = 1
    const defaultReleaseWeight = 0.1
    const controls = detailSlug || window.location.pathname === '/'
      ? null
      : $('dl.fact-grid') ?? createElement('dl', { className: 'fact-grid blend-score-controls' })
    const weightControls = controls && createElement('dd')
    if (controls) {
      controls.append(createElement('div', {}, [createElement('dt', { textContent: 'Score weights' }), weightControls]))
      if (!controls.isConnected) table.parentElement.before(controls)
    }

    function addScoreControl(id, label, initialWeight = defaultWeight) {
      const input = createElement('input', {
        id,
        type: 'range',
        min: '0',
        max: '1',
        step: '0.1',
        value: String(initialWeight)
      })
      weightControls.append(createElement('div', {}, [
        createElement('label', { htmlFor: id, className: 'mono' }, [label]),
        createElement('br'),
        input
      ]))
      input.addEventListener('input', showCombinedScores)
      return input
    }

    const [intelligenceWeightInput, pricePenaltyInput, releaseWeightInput, valueWeightInput] = controls
      ? [
        addScoreControl('blend-intelligence-weight', 'Intelligence weight'),
        addScoreControl('blend-price-penalty', 'Price weight', defaultPriceWeight),
        addScoreControl('blend-release-weight', 'Release weight', defaultReleaseWeight),
        addScoreControl('blend-value-weight', 'Intelligence per $ weight', 0)
      ]
      : []

    function showCombinedScores() {
      const intelligenceWeight = intelligenceWeightInput?.valueAsNumber ?? defaultWeight
      const pricePenalty = pricePenaltyInput?.valueAsNumber ?? defaultWeight
      const releaseWeight = releaseWeightInput?.valueAsNumber ?? defaultReleaseWeight
      const valueWeight = valueWeightInput?.valueAsNumber ?? 0
      const now = Date.now()
      const year = 365 * 24 * 60 * 60 * 1000
      let lowest = Infinity
      let highest = -Infinity
      const inputs = releaseCells.map(({ row, cell, intelligenceScore }) => {
        const price = row.cells[blendTh.cellIndex]?.dataset.sort ?? ''
        const intelligence = intelligenceScore?.average ?? ''
        const value = intelligence !== '' && price !== '' && Number(price) > 0 ? intelligence / Number(price) : 0
        return { cell, price, intelligence, value }
      })
      const bestValue = inputs.reduce((best, { value }) => Math.max(best, value), 0)
      const scores = inputs.map(({ cell, price, intelligence, value }) => {
        const hasInputs = (intelligence !== '' || intelligenceWeight === 0) && (price !== '' || pricePenalty === 0)
        const releasedAt = Date.parse(cell.dataset.sort)
        const ageInYears = Math.max(0, now - releasedAt) / year
        const releaseBonus = Number.isFinite(ageInYears) ? 100 * releaseWeight * 2 ** -ageInYears : 0
        const valueFraction = intelligence !== '' && price !== '' && Number(price) === 0 && intelligence > 0
          ? 1
          : bestValue > 0
          ? value / bestValue
          : 0
        const valueBonus = 10 * valueWeight * valueFraction
        const score = hasInputs
          ? Number(intelligence) * intelligenceWeight - Number(price) * pricePenalty + releaseBonus + valueBonus
          : NaN
        if (Number.isFinite(score)) {
          lowest = Math.min(lowest, score)
          highest = Math.max(highest, score)
        }
        return score
      })

      releaseCells.forEach(({ intelligenceScore, combinedScoreCell }, index) => {
        const score = scores[index]
        const hasScore = Number.isFinite(score)
        const fraction = lowest === highest ? 0.5 : (score - lowest) / (highest - lowest)
        const usesIntelligence = (intelligenceWeight > 0 || valueWeight > 0) && intelligenceScore?.averageText
          && intelligenceScore.average !== ''
        const fallback = hasScore && usesIntelligence && intelligenceScore.fallback
        combinedScoreCell.textContent = hasScore ? `${scoreFormatter.format(fraction)}${fallback ? '*' : ''}` : '-'
        combinedScoreCell.title = hasScore && usesIntelligence
          ? `Avg Intelligence: ${intelligenceScore.averageText} · ${intelligenceScore.averageCoverage}${
            intelligenceScore.fallback ? ` · Fallback score from ${intelligenceScore.matchedSlug}` : ''
          }`
          : ''
        combinedScoreCell.dataset.sort = hasScore ? fraction.toFixed(3) : ''
      })
      const direction = combinedScoreTh.getAttribute('aria-sort')
      if (direction) sortRows(combinedScoreTh, direction)
    }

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
        return releaseCells.map(releaseRow => {
          const { row, cell } = releaseRow
          const providerModel = $('[data-copy-value]', row)?.dataset.copyValue
          const modelLink = $('a[href^="/models/"]', row)?.getAttribute('href')
          const linkedModel = modelLink?.replace(/^\/models\//, '').replace(/\/$/, '')
          const date = dates.get(providerModel) ?? dates.get(linkedModel)
          cell.textContent = date || '-'
          cell.dataset.sort = date || ''
          return { releaseRow, canonicalId: canonicalIds.get(providerModel) ?? linkedModel }
        })
      })
      .catch(error => {
        console.warn('[Blend] Could not load model metadata:', error)
        return []
      })

    loadScores(async findScore => {
      for (const { releaseRow, canonicalId } of await modelRows) {
        const slug = canonicalId?.split('/').at(-1) ?? detailSlug
        const intelligenceScore = getIntelligenceScore(findScore, slug)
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
