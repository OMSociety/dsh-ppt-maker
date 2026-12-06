import { describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { parse } from 'yaml'
import { extractDesignMeta, syncAndValidateThemes } from '../scripts/extract-themes.mjs'
import { listThemes } from '../src/core/theme.js'

const DESIGN_ROOT = path.resolve(process.cwd(), 'skills/ppt-maker/reference/design_system')

describe('design_system 主题与 theme.yml 完整性', () => {
  it('30 套主题的 design.md 与 theme.yml 均通过同步与结构校验，且 H1 唯一', async () => {
    const res = await syncAndValidateThemes(DESIGN_ROOT, { checkOnly: true })
    expect(res.total).toBe(30)
    expect(res.issues).toEqual([])
  })

  it('每套 theme.yml 保留可执行结构（colors / textStyles）且 listThemes 全量可发现', async () => {
    const themes = await listThemes(process.cwd())
    expect(themes).toHaveLength(30)
    expect(themes.every((t) => t.executable === true)).toBe(true)

    const names = new Set(themes.map((t) => t.name))
    expect(names.size).toBe(30)

    for (const fam of await readdir(DESIGN_ROOT, { withFileTypes: true })) {
      if (!fam.isDirectory()) continue
      const famDir = path.join(DESIGN_ROOT, fam.name)
      for (const entry of await readdir(famDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const md = await readFile(path.join(famDir, entry.name, 'design.md'), 'utf8')
        const yml = parse(await readFile(path.join(famDir, entry.name, 'theme.yml'), 'utf8'))
        const meta = extractDesignMeta(md)
        expect(meta.paletteFound).toBe(true)
        expect(meta.typographyFound).toBe(true)
        expect(meta.hexes.length).toBeGreaterThan(0)
        expect(yml.name).toBe(meta.heading)
        expect(Object.keys(yml.colors ?? {}).length).toBeGreaterThan(0)
        expect(Object.keys(yml.textStyles ?? {}).length).toBeGreaterThan(0)
      }
    }
  })

  it('任何主题校验失败时，全目录均保持原字节', async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'dsh-theme-validation-'))
    try {
      const original = 'name: Before\ncolors: { primary: "#FFFFFF" }\ntextStyles: { body: { fontSize: 20 } }\n'
      const files: string[] = []
      for (const name of ['a-valid', 'z-invalid']) {
        const dir = path.join(tmpRoot, 'academic', name)
        await mkdir(dir, { recursive: true })
        await writeFile(path.join(dir, 'design.md'), `# ${name}\n\n## 二、调色板\n#FFFFFF\n\n## 四、字体与字阶\n字体说明\n`)
        const file = path.join(dir, 'theme.yml')
        const content = name === 'z-invalid' ? original.replace('colors: { primary: "#FFFFFF" }', 'colors: []') : original
        await writeFile(file, content)
        files.push(file)
      }
      const before = await Promise.all(files.map(file => readFile(file, 'utf8')))
      const result = await syncAndValidateThemes(tmpRoot, { checkOnly: false })
      expect(result.updated).toBe(0)
      expect(result.issues).toEqual([expect.stringContaining('colors 必须是非空映射')])
      expect(await Promise.all(files.map(file => readFile(file, 'utf8')))).toEqual(before)
    } finally {
      await rm(tmpRoot, { recursive: true, force: true })
    }
  })

  it('写入模式正确转义含特殊字符的标题并完整保留 colors / textStyles / tableStyles', async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'dsh-theme-sync-'))
    try {
      const themeDir = path.join(tmpRoot, 'academic', 'sample-theme')
      await mkdir(themeDir, { recursive: true })
      const specialTitle = '中文主题: 测试 #1'
      await writeFile(
        path.join(themeDir, 'design.md'),
        [
          `# ${specialTitle}`,
          '',
          '## 二、调色板',
          '- 画布主背景 `#FFFFFF`',
          '- 主强调色 `#123456`',
          '',
          '## 四、字体与字阶',
          '- 字体组合：`{latin: Liter, ea: MiSans}`'
        ].join('\n'),
        'utf8'
      )
      const originalYml = [
        '# 保留注释',
        'name: >-',
        '  Multi-line',
        '  Name',
        'colors:',
        '  background: "#FFFFFF"',
        '  primary: "#123456"',
        '  customAccent: "#ABCDEF"',
        'textStyles:',
        '  body:',
        '    fontFamily: { latin: Liter, ea: MiSans }',
        '    fontSize: 16',
        '  title:',
        '    fontFamily: { latin: Liter, ea: MiSans }',
        '    fontSize: 32',
        '    bold: true',
        'tableStyles:',
        '  default:',
        '    firstRowStyle:',
        '      bold: true',
        '      fill: { type: solid, color: "$primary" }'
      ].join('\n') + '\n'
      await writeFile(path.join(themeDir, 'theme.yml'), originalYml, 'utf8')

      const writeRes = await syncAndValidateThemes(tmpRoot, { checkOnly: false })
      expect(writeRes.total).toBe(1)
      expect(writeRes.updated).toBe(1)
      expect(writeRes.issues).toEqual([])

      const writtenText = await readFile(path.join(themeDir, 'theme.yml'), 'utf8')
      const parsed = parse(writtenText)
      expect(writtenText).toContain('# 保留注释')
      expect(parsed).toEqual({ ...parse(originalYml), name: specialTitle })
      expect(parsed.colors).toEqual({
        background: '#FFFFFF',
        primary: '#123456',
        customAccent: '#ABCDEF'
      })
      expect(parsed.textStyles.body.fontSize).toBe(16)
      expect(parsed.textStyles.title.fontSize).toBe(32)
      expect(parsed.tableStyles.default.firstRowStyle.fill.color).toBe('$primary')

      const recheck = await syncAndValidateThemes(tmpRoot, { checkOnly: true })
      expect(recheck.issues).toEqual([])
      expect((await syncAndValidateThemes(tmpRoot, { checkOnly: false })).updated).toBe(0)
      expect(await readFile(path.join(themeDir, 'theme.yml'), 'utf8')).toBe(writtenText)
    } finally {
      await rm(tmpRoot, { recursive: true, force: true })
    }
  })
})
