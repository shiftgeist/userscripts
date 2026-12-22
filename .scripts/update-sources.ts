#!/usr/bin/env node

// collects and verifies sources

import { readFileSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const urlStart = 'https://raw.githubusercontent.com/shiftgeist/userscripts/refs/heads/main/'
const rootPath = resolve(import.meta.filename, '../..')
const regexName = /@(?:name)\s+(.+)/g
const regexDesc = /@(?:description)\s+(.+)/g
const regexUrlUpdate = /@(?:update)URL\s+(\S+)/g
const regexUrlDownload = /@(?:download)URL\s+(\S+)/g

const files = await readdir(rootPath, { recursive: true, withFileTypes: true })

const sources = files.filter(v =>
  v.isFile() && v.name.includes('.user.js') && !v.parentPath.includes('/node_modules/')
  && !v.parentPath.includes('.template')
  && !v.parentPath.includes('/.git/')
).map(v => {
  const path = join(v.parentPath, v.name)
  const pathShort = path.replace(rootPath, '').slice(1)
  const script = urlStart + pathShort

  const content = readFileSync(path, { encoding: 'utf-8' })
  const name = [...content.matchAll(regexName)].map(m => m[1])?.at(0)
  const desc = [...content.matchAll(regexDesc)].map(m => m[1])?.at(0)
  const urlUpdate = [...content.matchAll(regexUrlUpdate)].map(m => m[1])?.at(0)
  const urlDownlaod = [...content.matchAll(regexUrlDownload)].map(m => m[1])?.at(0)

  const invalid = []

  if (!name) invalid.push(['name missing', script])
  if (!desc) invalid.push(['description missing', script])
  if (name && ['Put your description here.', '${DESCRIPTION}'].includes(name)) invalid.push(['Invalid headline', name])
  if (urlUpdate !== script) {
    invalid.push(['Invalid update url', `
  Expected: ${script}
  Got:      ${urlUpdate}`])
  }
  if (urlDownlaod !== script) {
    invalid.push(['Invalid downlaod url', `
  Expected: ${script}
  Got:      ${urlDownlaod}`])
  }
  if (urlUpdate !== urlDownlaod) invalid.push(['Urls', 'Update & Download urls not matching'])

  return {
    name,
    desc,
    pathShort,
    path,
    script,
    urlUpdate,
    urlDownlaod,
    invalid
  }
}).sort((a, b) => {
  if (!a.name || !b.name) return -1

  return a.name?.localeCompare(b.name)
})

const validation = sources.filter(s => s.invalid.length)
if (validation.length) {
  console.log(`Invalid script details ⚠️ ${validation.length}/${sources.length}`)

  for (const script of validation) {
    console.log()
    console.log(`${script.invalid.length} errors found in ${script.pathShort}`)
    for (const [left, right] of script.invalid) {
      console.log(`${left}: ${right}`)
    }
  }

  process.exit(1)
} else {
  console.log('All scripts valid ✅')
}

function updateSection(filePath: string, startMarker: string, endMarker: string, newContent: string) {
  const text = readFileSync(filePath, 'utf8')

  const startIdx = text.indexOf(startMarker)
  const endIdx = text.indexOf(endMarker)

  if (startIdx === -1 || endIdx === -1) {
    throw new Error('Markers not found')
  }

  const before = text.slice(0, startIdx + startMarker.length)
  const after = text.slice(endIdx)

  const updated = `${before}\n${newContent}\n${after}`

  writeFileSync(filePath, updated)

  console.log(`Wrote ${sources.length} sections to ${filePath} updated ✅`)
}

const scriptDocs = '\n' + sources.map(s => {
  return `### ${s.name}

> ${s.desc}

Install: [${s.pathShort}](${s.urlUpdate})
`
}).join('\n')

// console.log()
// console.log(scriptDocs)

updateSection(
  'README.md',
  '<!-- SCRIPTS:START -->',
  '<!-- SCRIPTS:END -->',
  scriptDocs
)
