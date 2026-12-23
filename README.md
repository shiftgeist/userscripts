# Userscripts

> Collection of userscripts

## Scripts

<!-- SCRIPTS:START -->

### Amazon.de — Bestseller by default

> Select Bestseller when Amazon.de defaults to Empfohlen. Keep manual sort choices.

Install: [amazon.de/sort-popular.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/amazon.de/sort-popular.user.js)

### Ampido Sorting

> Adds sorting (distance, rating, reviews, price) to Ampido parking search results

Install: [ampido.com/sort.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/ampido.com/sort.user.js)

### Azure DevOps Repository Commit History Utils

> Adds a button to copy the commit hash on Azure DevOps repository commit history pages

Install: [azure/devops-commits-utils.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/azure/devops-commits-utils.user.js)

### CGN Airport Busiest Flight Window Analyzer

> Analyzes flight data from Cologne Bonn Airport (CGN) to find the busiest time windows for plane spotting, based on user-specified date and time range and maximum window duration.

Install: [koeln-bonn-airport.de/arrival-departure-bussy-flight-window.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/koeln-bonn-airport.de/arrival-departure-bussy-flight-window.user.js)

### Copy food specs

> Shows button to copy specs of food with tab seperation

Install: [fddb.info/copy-food-specs.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/fddb.info/copy-food-specs.user.js)

### DeepL: Text Chunker

> Chunk long text, step through chunks, copy all translations

Install: [deepl.com/text-chunker.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/deepl.com/text-chunker.user.js)

### DOM Tools: Slim HTML Copier

> Pick an element and copy a slimmed-down, agent-friendly HTML snapshot to clipboard

Install: [_devtools/copy-slim-html-selector.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/_devtools/copy-slim-html-selector.user.js)

### Dribbble: Sort by Likes

> Sorts Dribbble search results by like count, descending

Install: [dribbble.com/sort-by-like-count.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/dribbble.com/sort-by-like-count.user.js)

### Geizhals: Copy as CSV

> Copy product specifications in category-specific column order.

Install: [geizhals.de/copy-as-csv.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/geizhals.de/copy-as-csv.user.js)

### Geizhals: Sort by reliable rating

> Sort Geizhals result cards by rating confidence and review count.

Install: [geizhals.de/sort-by-reliable-combined.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/geizhals.de/sort-by-reliable-combined.user.js)

### GitHub: Undiscovered Trending

> Hide starred repos in trending and remove slob

Install: [github.com/undiscovered-trending/script.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/github.com/undiscovered-trending/script.user.js)

### Jira Ticket → Markdown

> Copies the open Jira ticket as Markdown, its issue key, or a git branch name

Install: [atlassian.net/jira-ticket.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/atlassian.net/jira-ticket.user.js)

### models.dev Blend Model Pricing

> Show blended token prices, model release dates, and Artificial Analysis Intelligence Index scores

Install: [models.dev/blend-model-pricing.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/models.dev/blend-model-pricing.user.js)

### Price List (avg, med, min, max)

> Collect prices on supported listing pages, show stats, copy to clipboard

Install: [multi/price-list/script.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/multi/price-list/script.user.js)

### Redirector

> Redirect pages with a configurable list of URLs.

Install: [multi/redirector.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/multi/redirector.user.js)

### Watch later: Better remove watched

> Delete videos that you watch at customizable percent

Install: [youtube.com/better-remove-watched/script.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/youtube.com/better-remove-watched/script.user.js)

### WhatsApp: Chat Text and Image URL Exporter

> Read the open WhatsApp Web chat while you scroll, cache it and export it as JSON.

Install: [web.whatsapp.com/export/script.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/web.whatsapp.com/export/script.user.js)

### YouTube: Keep Controls Visible on Pause

> ${DESCRIPTION}

Install: [youtube.com/controls-visible-on-pause.user.js](https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/youtube.com/controls-visible-on-pause.user.js)

<!-- SCRIPTS:END -->

## More

- https://greasyfork.org/en/users/1438639-shiftgeist

## Developers

### Timestamp

Update `@timestamp` for every source edit.
Use local time in the format `YYYYMMDD.HHT`.
`HH` gives the hour in 24-hour format.
`T` gives the tens digit of the minute.
For example, 09:41 on 2026-11-05 gives `20261105.094`.

```
├── _devtools
│   └── copy-slim-html-selector.user.js
├── dribbble.com
│   └── sort-by-like-count.user.js
├── fddb.info
│   └── copy-food-specs.user.js
├── geizhals.de
│   └── sort-by-reliable-combined.user.js
├── github.com
│   └── undiscovered-trending
│       └── script.user.js
├── koeln-bonn-airport.de
│   └── arrival-departure-bussy-flight-window.user.js
├── multi
│   └── price-list
│       └── script.user.js
└── youtube.com
    ├── better-remove-watched
    │   ├── script.user.js
    │   └── slim-html_www.youtube.com_playlist?list=WL
    └── controls-visible-on-pause.user.js
```

```js
const meta = `
// ==UserScript==
// @name        ${NAME}
// @namespace   shiftgeist
// @icon        https://www.google.com/s2/favicons?sz=64&domain=${WEBSITE} or https://fav.farm/${EMOJI}
// @version     0.0.1
// @timestamp   20260926.140
//
// @match       https://${MATCH_WEBSITE}*
// @grant       none
// @run-at      document-idle
//
// @author      shiftgeist
// @description ${DESCRIPTION}
// @license     GNU GPLv3
//
// @homepage    https://github.com/shiftgeist/userscripts
// @updateURL   https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/${PATH}.user.js
// @downloadURL https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/${PATH}.user.js
// @supportURL  https://github.com/shiftgeist/userscripts/issues
// ==/UserScript==
`
```

PATH

- Strip `www.`
- Filename: `${name}.user.js` or `${name}/script.user.js` if more then user.js

Build tree

```sh
tree -P '*.js' -I 'node_modules|dist' --noreport
```

## Tasks

- [ ] Provide `${PATH}.meta.js` for `@updateURL`
