/**
 * 校验中文设计文档与可执行主题，同步一级标题到 theme.yml 的 name。
 * 全目录校验通过后才写入；颜色、文字样式、表格样式与注释由 YAML 文档节点保留。
 * 用法：node scripts/extract-themes.mjs [--check]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMap, parseDocument } from 'yaml'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DESIGN_ROOT = path.join(root, 'skills', 'ppt-maker', 'reference', 'design_system')

export function extractDesignMeta(md) {
  const headings = [...md.matchAll(/^#[ \t]+(.+)$/gm)]
  const heading = headings.length === 1 ? headings[0][1].trim() : null
  const paletteSection = /##[ \t]*二、调色板\r?\n([\s\S]*?)(?=\n##[ \t]|$)/.exec(md)?.[1] ?? ''
  const typographySection = /##[ \t]*四、字体与字阶\r?\n([\s\S]*?)(?=\n##[ \t]|$)/.exec(md)?.[1] ?? ''
  const hexes = [...new Set([...paletteSection.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((m) => `#${m[1].toUpperCase()}`))]
  return { heading, paletteFound: paletteSection.trim().length > 0, typographyFound: typographySection.trim().length > 0, hexes }
}

export async function syncAndValidateThemes(designRoot = DESIGN_ROOT, { checkOnly = true } = {}) {
  const families = await readdir(designRoot, { withFileTypes: true })
  const seenNames = new Set()
  const issues = []
  const pending = []
  let total = 0

  for (const family of families) {
    if (!family.isDirectory()) continue
    const familyDir = path.join(designRoot, family.name)
    for (const entry of await readdir(familyDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      total += 1
      const id = `${family.name}/${entry.name}`
      const designFile = path.join(familyDir, entry.name, 'design.md')
      const ymlFile = path.join(familyDir, entry.name, 'theme.yml')
      const md = await readFile(designFile, 'utf8')
      const doc = parseDocument(await readFile(ymlFile, 'utf8'))
      const meta = extractDesignMeta(md)

      if (!meta.heading) issues.push(`${id}: design.md 必须有且仅有一个一级标题`)
      else if (seenNames.has(meta.heading)) issues.push(`${id}: 一级标题重复 "${meta.heading}"`)
      else seenNames.add(meta.heading)
      if (!meta.paletteFound || meta.hexes.length === 0) issues.push(`${id}: design.md 缺少调色板内容或 HEX 色值`)
      if (!meta.typographyFound) issues.push(`${id}: design.md 缺少字体与字阶内容`)
      if (doc.errors.length > 0) {
        issues.push(...doc.errors.map((error) => `${id}: ${error.message}`))
        continue
      }
      if (!isMap(doc.contents)) {
        issues.push(`${id}: theme.yml 根节点必须是映射`)
        continue
      }
      for (const key of ['colors', 'textStyles']) {
        const node = doc.get(key, true)
        if (!isMap(node) || node.items.length === 0) issues.push(`${id}: theme.yml 的 ${key} 必须是非空映射`)
      }
      if (doc.has('tableStyles') && !isMap(doc.get('tableStyles', true))) {
        issues.push(`${id}: theme.yml 的 tableStyles 必须是映射`)
      }
      if (meta.heading && doc.get('name') !== meta.heading) {
        if (checkOnly) issues.push(`${id}: theme.yml 的 name 与 design.md 一级标题不一致`)
        else {
          doc.set('name', meta.heading)
          pending.push({ file: ymlFile, content: doc.toString() })
        }
      }
    }
  }
  if (issues.length > 0) return { total, updated: 0, issues }
  for (const { file, content } of pending) await writeFile(file, content, 'utf8')
  return { total, updated: pending.length, issues }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await syncAndValidateThemes(DESIGN_ROOT, { checkOnly: process.argv.includes('--check') })
  if (res.issues.length > 0) {
    console.error(`[themes] 发现 ${res.issues.length} 个问题：`)
    for (const err of res.issues) console.error(`  - ${err}`)
    process.exitCode = 1
  } else console.log(`[themes] 校验通过：共 ${res.total} 套主题，同步展示名 ${res.updated} 份。`)
}
