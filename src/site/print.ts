import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Icon } from '@phosphor-icons/react'
import {
  AppleLogo, Bell, Broom, CalendarBlank, Clock, Couch, DownloadSimple, Flag,
  LinuxLogo, Notebook, Play, Repeat, Tray, WindowsLogo, X,
} from '@phosphor-icons/react/ssr'
import type { LinePart } from '../core/lineparts'
import { DOWNLOAD_GROUPS, EXTENSION_DOWNLOAD } from '../shared/download'
import { APPS } from '../shared/import/apps'
import { day, timeOf } from './calendar'
import { lines, reading } from './lines'

// Only the build uses React. The browser gets the same Phosphor shapes as Capture, as plain SVG.
const icons: Record<string, Icon> = {
  when: CalendarBlank, often: Repeat, ring: Bell, length: Clock, ledger: Notebook, couch: Couch,
  chore: Broom, tray: Tray, level: Flag, play: Play, download: DownloadSimple, close: X,
  mac: AppleLogo, windows: WindowsLogo, linux: LinuxLogo,
}
const filled = new Set(['play', 'mac', 'windows', 'linux'])
const icon = (name: string) => icons[name] ? renderToStaticMarkup(createElement(icons[name], {
  size: name === 'mac' || name === 'windows' || name === 'linux' ? 24 : 20,
  weight: filled.has(name) ? 'fill' : 'regular', 'aria-hidden': true,
})) : ''
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Hold the printed examples at Monday morning. A visitor's own line uses their day and time zone.
export const sample = (line: string) => reading(line, Date.UTC(2026, 11, 28, 10), 'UTC')
const chips = (parts: LinePart[]) => parts.map((p) => `<span class="part">${icon(p.kind)}${esc(p.label)}</span>`).join('')
export const sheet = () => lines.map((line) =>
  `<tr><td>${esc(line)}</td><td><div class="parts">${chips(sample(line).parts)}</div></td></tr>`).join('\n')

function calendar() {
  const before = day(false)
  const after = day(true)
  const labels = Array.from({ length: 9 }, (_, i) => `<span>${timeOf(i + 9)}</span>`).join('')
  const blocks = after.map(({ title, start, code }) => {
    const was = before.find((t) => t.title === title)
    const when = start > 24 ? `tomorrow, ${timeOf(start)}` : timeOf(start)
    const texts = was && was.start !== start
      ? `<span class="before sr">${timeOf(was.start)}</span><span class="after ${start > 24 ? '' : 'sr'}">: ${when}</span>`
      : `<span class="sr">: ${when}</span>`
    return `<li class="${!was ? 'extra' : start > 24 ? 'later' : was.start !== start ? 'moved' : 'fixed'}" data-code="${code}"><span>${title}${texts}</span></li>`
  })
  return `<div class="hours" aria-hidden="true">${labels}</div><ol>${blocks.join('')}</ol>`
}

function customDownloads() {
  const groups = DOWNLOAD_GROUPS.map(({ os, name, primary, others }) => {
    const links = [primary, ...others].map((item) =>
      `<a href="/download/${esc(item.file)}" data-file="${esc(item.file)}"><span>${esc(item.label)}</span></a>`).join('')
    return `<div class="custom-group" data-os="${os}"><h3>${icon(os)}${esc(name)}</h3>${links}</div>`
  }).join('')
  const ext = `<div class="custom-ext"><a href="/download/${esc(EXTENSION_DOWNLOAD.file)}" data-file="${esc(EXTENSION_DOWNLOAD.file)}"><span>${esc(EXTENSION_DOWNLOAD.label)}</span></a></div>`
  return `<div class="custom-grid">${groups}${ext}</div>`
}

function footerDownloads() {
  return DOWNLOAD_GROUPS.map(({ os, name, primary, others }) => {
    const more = others.map((item) =>
      `<a href="/download/${esc(item.file)}" data-file="${esc(item.file)}">${esc(item.label)}</a>`).join('')
    return `<section class="dl-group" data-os="${os}"><h3>${icon(os)}<span>${esc(name)}</span></h3><a class="button" href="/download/${esc(primary.file)}" data-file="${esc(primary.file)}" aria-label="Download for ${esc(name)}">Download</a><div class="dl-more"><span>${esc(primary.label)}, or</span>${more}</div></section>`
  }).join('')
}

export function print(html: string) {
  const example = 'home: ' + lines[0]
  return html
    .replace('<!-- icons -->', Object.keys(icons).filter((k) => !['play', 'close'].includes(k))
      .map((k) => `<template id="icon-${k}">${icon(k)}</template>`).join(''))
    .replace(/<!-- icon (\w+) -->/g, (_, id) => icon(id))
    .replace('%example%', example)
    .replace('<!-- parts -->', chips(sample(example).parts))
    .replace('<!-- examples -->', [example, lines[1], lines[2]].map((s) => `<button type="button">${esc(s)}</button>`).join(''))
    .replace('<!-- custom-downloads -->', customDownloads())
    .replace('<!-- footer-downloads -->', footerDownloads())
    .replace('<!-- sheet -->', sheet())
    .replace('<!-- calendar -->', calendar())
    .replace('<!-- crates -->', APPS.map(({ name }) => `<li class="wood"><span>${esc(name)}</span></li>`).join(''))
}
