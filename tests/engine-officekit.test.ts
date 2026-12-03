/**
 * 引擎适配层测试：PPTD 模型 → @office-kit/pptx → pptx 字节。
 *
 * 断言只走引擎公开面（buildDeck + saveDeck），再用 loadPresentation 把落盘字节
 * 读回来——这同时是映射规则的金标准往返校验。
 */
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { moveSlide, type PresentationData, loadPresentation, getSlides, getSlideShapes, getShapeText, getShapeBounds, getSlideSize, getSlideTransition, getShapeXmlString, getPresentationFonts, getPresentationTheme } from '@office-kit/pptx'
import { createOfficeKitEngine } from '../src/core/engine/officekit.js'
import type { BuildContext } from '../src/core/engine/types.js'
import { validateExportConfig, type Page, type Presentation } from '../src/core/pptd/parse.js'

function ctx(overrides: Partial<BuildContext> = {}): BuildContext {
  return {
    projectDir: '/tmp/pptd-test',
    loadMedia: async () => {
      throw new Error('no media in tests')
    },
    warnings: [],
    ...overrides
  }
}

function deck(overrides: Partial<Presentation> = {}): Presentation {
  return {
    profile: 'generate',
    size: [960, 540],
    theme: {
      colors: { primary: '#2563EB', text: '#1F2937' },
      textStyles: { title: { fontSize: 40, color: '$primary' } }
    },
    export: { fontEmbed: 'subset', transition: 'morph', animations: 'auto' },
    pages: ['pages/01.page'],
    ...overrides
  }
}

describe('officekit 引擎', () => {
  it('单页 deck（一个文本框）能构建并保存成字节', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        {
          elementId: 'title1',
          elementType: 'text',
          bounds: [100, 200, 760, 80],
          content: { style: '$title', align: ['center', 'middle'], text: '年度工作总结' }
        }
      ]
    }
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    expect(built.warnings).toEqual([])
    const bytes = await engine.saveDeck(built.native)
    expect(bytes.byteLength).toBeGreaterThan(1000)

    const back = await loadPresentation(bytes)
    expect(getSlides(back)).toHaveLength(1)
    const size = getSlideSize(back)
    expect(size).not.toBeNull()
    // 960 px × 12700 EMU/px = 12192000; 540 × 12700 = 6858000
    expect(Number(size!.width)).toBe(12192000)
    expect(Number(size!.height)).toBe(6858000)

    const shapes = getSlideShapes(getSlides(back)[0])
    expect(shapes).toHaveLength(1)
    expect(getShapeText(shapes[0])).toBe('年度工作总结')
    const bounds = getShapeBounds(shapes[0])
    expect(Number(bounds!.x)).toBe(100 * 12700)
    expect(Number(bounds!.w)).toBe(760 * 12700)
  })

  it('经 theme.colors 解析 $key 颜色', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        {
          elementId: 'box',
          elementType: 'shape',
          bounds: [10, 10, 100, 50],
          shapeName: 'roundRect',
          fill: { type: 'solid', color: '$primary' }
        }
      ]
    }
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const shapes = getSlideShapes(getSlides(back)[0])
    expect(shapes).toHaveLength(1)
  })

  it('默认写 morph 转场，export.transition=fade 写淡入，none 时不写', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = { elements: [] }
    const withMorph = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    const morphBack = await loadPresentation(await engine.saveDeck(withMorph.native))
    expect(getSlideTransition(getSlides(morphBack)[0])?.effect).toBe('morph')
    expect(getSlideTransition(getSlides(morphBack)[0])?.durationMs).toBe(2000)

    const withFade = await engine.buildDeck(
      { deck: deck({ export: { fontEmbed: 'off', transition: 'fade', animations: 'off' } }), pages: [page] },
      ctx()
    )
    const fadeBack = await loadPresentation(await engine.saveDeck(withFade.native))
    expect(getSlideTransition(getSlides(fadeBack)[0])?.effect).toBe('fade')
    expect(getSlideTransition(getSlides(fadeBack)[0])?.durationMs).toBe(700)

    const noTransition = await engine.buildDeck(
      { deck: deck({ export: { fontEmbed: 'off', transition: 'none', animations: 'off' } }), pages: [page] },
      ctx()
    )
    const noneBytes = await engine.saveDeck(noTransition.native)
    const noneBack = await loadPresentation(noneBytes)
    expect(getSlideTransition(getSlides(noneBack)[0])).toBeNull()
  })

  it('export.transitionMs 覆盖转场时长，对平滑与淡入同样生效', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = { elements: [] }
    for (const transition of ['morph', 'fade'] as const) {
      const built = await engine.buildDeck(
        { deck: deck({ export: { fontEmbed: 'off', transition, transitionMs: 1200, animations: 'off' } }), pages: [page] },
        ctx()
      )
      const back = await loadPresentation(await engine.saveDeck(built.native))
      expect(getSlideTransition(getSlides(back)[0])?.durationMs).toBe(1200)
    }
  })

  it('export.transitionMs 取值非法时报阻断', () => {
    expect(validateExportConfig({ transitionMs: 0 }, 'deck#export').some((i) => i.level === 'blocker')).toBe(true)
    expect(validateExportConfig({ transitionMs: '2s' }, 'deck#export').some((i) => i.level === 'blocker')).toBe(true)
    expect(validateExportConfig({ transitionMs: 1500 }, 'deck#export')).toEqual([])
  })

  it('export.transition=auto 时轮换预设转场表', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = { elements: [] }
    const built = await engine.buildDeck(
      { deck: deck({ export: { fontEmbed: 'off', transition: 'auto', animations: 'off' } }), pages: [page, page, page, page] },
      ctx()
    )
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const effects = getSlides(back).map((s) => getSlideTransition(s)?.effect)
    expect(effects).toEqual(['fade', 'push', 'wipe', 'fade'])
  })

  it('不支持的特性记为 warnings，不让构建失败', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        { elementId: 'i1', elementType: 'icon', bounds: [0, 0, 32, 32], iconName: 'fas:house' } as never
      ]
    }
    const c = ctx()
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, c)
    expect(built.warnings.some((w) => w.includes('icon'))).toBe(true)
    const bytes = await engine.saveDeck(built.native)
    expect(bytes.byteLength).toBeGreaterThan(1000)
  })

  it('富文本标记落到 run 上', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        {
          elementId: 't1',
          elementType: 'text',
          bounds: [10, 10, 300, 60],
          content: { text: '正常<strong>加粗</strong>与<em>斜体</em>', fontSize: 20 }
        }
      ]
    }
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const shape = getSlideShapes(getSlides(back)[0])[0]
    expect(getShapeText(shape)).toBe('正常加粗与斜体')
  })

  // 终验缺陷 P1-c 回归：逆向 map 把 latin/ea 拼成逗号栈写进 font-family，
  // 导出端必须拆回两个 OOXML 槽位，绝不允许 "Liter, MiSans" 整体进 typeface。
  it('run 级逗号字体栈拆进 latin/ea 槽位', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        {
          elementId: 't1',
          elementType: 'text',
          bounds: [10, 10, 300, 60],
          content: { text: '<span style="font-family:Liter, MiSans">01 目录</span>', fontSize: 26 }
        }
      ]
    }
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    expect(built.fontsUsed).toContain('Liter')
    expect(built.fontsUsed).toContain('MiSans')
    expect(built.fontsUsed.some((f) => f.includes(','))).toBe(false)
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const xml = getShapeXmlString(getSlideShapes(getSlides(back)[0])[0])
    expect(xml).toContain('typeface="Liter"')
    expect(xml).toContain('typeface="MiSans"')
    expect(xml).not.toContain('Liter, MiSans')
  })

  // 终验缺陷 P1-b 回归：<ul>/<li> 必须落成 buChar + 27pt 悬挂缩进。
  it('列表标记转成 buChar 与悬挂缩进', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = {
      elements: [
        {
          elementId: 't1',
          elementType: 'text',
          bounds: [10, 10, 400, 200],
          content: { text: '<ul><li>第一条</li><li>第二条</li></ul>', fontSize: 20 }
        }
      ]
    }
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx())
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const xml = getShapeXmlString(getSlideShapes(getSlides(back)[0])[0])
    expect(xml).toContain('<a:buChar char="•"/>')
    expect(xml).toContain('marL="342900"')
    expect(xml).toContain('indent="-342900"')
  })

  // 终验缺陷「主题被重置」回归：title/body textStyles 的字体与 colors 里的
  // 规范色槽必须回写进包的主题部件，而不是停在库的 Office 默认。
  it('用 deck 主题给包主题打品牌（字体 + clrScheme）', async () => {
    const engine = createOfficeKitEngine()
    const themed = deck({
      theme: {
        colors: { primary: '#2563EB', accent1: '#009682', dark1: '#000000', light1: '#FFFFFF' },
        textStyles: {
          title: { fontFamily: { latin: 'Liter', ea: 'MiSans' } },
          body: { fontFamily: { latin: 'Liter', ea: 'MiSans' } }
        }
      }
    })
    const built = await engine.buildDeck({ deck: themed, pages: [{ elements: [] }] }, ctx())
    const bytes = await engine.saveDeck(built.native)
    const back = await loadPresentation(bytes)
    const fonts = getPresentationFonts(back)
    expect(fonts?.majorLatin).toBe('Liter')
    expect(fonts?.majorEastAsian).toBe('MiSans')
    expect(fonts?.minorLatin).toBe('Liter')
    const theme = getPresentationTheme(back)
    expect(theme?.accent1).toBe('#009682')
  })

  it('未声明字体时 run 与主题都写拉丁/东亚兜底', async () => {
    const bare = deck({ theme: undefined })
    const engine = createOfficeKitEngine()
    const built = await engine.buildDeck({ deck: bare, pages: [pageWithFont()] }, ctx())
    const back = await loadPresentation(await engine.saveDeck(built.native))
    const xml = getShapeXmlString(getSlideShapes(getSlides(back)[0])[0])
    const runs = xml.match(/<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/g) ?? []
    expect(runs.length).toBeGreaterThan(0)
    for (const run of runs) {
      expect(run).toContain('<a:latin typeface="Calibri"')
      expect(run).toContain('<a:ea typeface="Microsoft YaHei"')
    }
    expect(getPresentationFonts(back)).toMatchObject({
      majorLatin: 'Calibri', majorEastAsian: 'Microsoft YaHei',
      minorLatin: 'Calibri', minorEastAsian: 'Microsoft YaHei'
    })
  })

  it.each([
    [{ latin: 'Bahnschrift' }, 'Bahnschrift', 'Bahnschrift'],
    [{ ea: 'Noto Sans SC' }, 'Calibri', 'Noto Sans SC'],
    ['sans-serif', 'Calibri', 'Microsoft YaHei']
  ])('字体缺槽或 generic 值 %j 也有完整槽位', async (fontFamily, latin, ea) => {
    const engine = createOfficeKitEngine()
    const built = await engine.buildDeck({ deck: deck({ theme: undefined }), pages: [pageWithFont(fontFamily)] }, ctx())
    const back = await loadPresentation(await engine.saveDeck(built.native))
    const xml = getShapeXmlString(getSlideShapes(getSlides(back)[0])[0])
    expect(xml).toContain(`<a:latin typeface="${latin}"`)
    expect(xml).toContain(`<a:ea typeface="${ea}"`)
  })

  it('正文继承主题 body 字体，不被全局兜底覆盖', async () => {
    const themed = deck({
      theme: { textStyles: { body: { fontFamily: { latin: 'Aptos', ea: 'MiSans' } } } }
    })
    const engine = createOfficeKitEngine()
    const built = await engine.buildDeck({ deck: themed, pages: [pageWithFont()] }, ctx())
    const back = await loadPresentation(await engine.saveDeck(built.native))
    const xml = getShapeXmlString(getSlideShapes(getSlides(back)[0])[0])
    expect(xml).toContain('<a:latin typeface="Aptos"')
    expect(xml).toContain('<a:ea typeface="MiSans"')
  })

  it.each([
    ['contain', [50, 0, 100, 100], undefined],
    ['contain', [75, 0, 50, 100], { left: 0.5 }],
    ['cover', [0, 0, 200, 100], { left: 0.5 }]
  ] as const)('%s 先裁剪，再按可见宽高比适配 %j', async (fit, expected, crop) => {
    const page: Page = { elements: [{ elementId: 'photo', elementType: 'image', bounds: [0, 0, 200, 100], src: 'square.png', fit, crop }] }
    const engine = createOfficeKitEngine()
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx({ loadMedia: async () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }))
    const back = await loadPresentation(await engine.saveDeck(built.native))
    const pic = getSlideShapes(getSlides(back)[0])[0]
    const { x, y, w, h } = getShapeBounds(pic)!
    expect([x, y, w, h].map(n => Number(n) / 12700)).toEqual(expected)
    const xml = getShapeXmlString(pic)
    if (crop) expect(xml).toContain('l="50000"')
    if (fit === 'cover') expect(xml).toMatch(/<a:srcRect[^>]*t="37500"[^>]*b="37500"/)
  })

  it('custom cropShape 保留 p:pic 并写完整 DrawingML 轮廓', async () => {
    const page = {
      elements: [{
        elementId: 'photo', elementType: 'image', bounds: [0, 0, 380, 420], src: 'media/pixel.png', fit: 'cover',
        cropShape: { shapeName: 'custom', viewBox: [380, 420], path: 'M 0 0 L 380 0 L 380 420 L 120 420 Z' }
      }]
    } as Page
    const engine = createOfficeKitEngine()
    const built = await engine.buildDeck({ deck: deck(), pages: [page] }, ctx({
      loadMedia: async () => Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
    }))
    const saved = await engine.saveDeck(built.native)
    const xml = strFromU8(unzipSync(saved)['ppt/slides/slide1.xml'])
    expect(xml).toContain('<p:pic>')
    expect(xml).toContain('<a:custGeom>')
    expect(xml).toContain('<a:path w="380000" h="420000">')
    expect(xml).toContain('<a:lnTo><a:pt x="120000" y="420000"/></a:lnTo>')
    expect(xml).toContain('<a:close/>')
    expect(xml).toContain('<a:srcRect l="4762" r="4762"/>')
    expect(built.warnings.join('\n')).not.toContain('cropShape custom 暂不支持')
  })

  it('调整页序后轮廓仍写入原图片所在部件', async () => {
    const engine = createOfficeKitEngine()
    const page: Page = { elements: [{ elementId: 'masked', elementType: 'image', src: 'a.png', bounds: [0, 0, 100, 100], cropShape: { shapeName: 'custom', viewBox: [10, 10], path: 'M0 0L10 0L5 10Z' } }] }
    const built = await engine.buildDeck({ deck: deck(), pages: [page, pageWithFont()] }, ctx({ loadMedia: async () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }))
    const pres = built.native as PresentationData
    moveSlide(pres, getSlides(pres)[1], 0)
    const back = await loadPresentation(await engine.saveDeck(pres))
    expect(getShapeXmlString(getSlideShapes(getSlides(back)[1])[0])).toContain('<a:custGeom>')
  })

  it.each(['contain', 'cover', 'fill'])('损坏的 %s 图片带页码和元素 ID 阻断', async fit => {
    const page: Page = { elements: [{ elementId: 'broken', elementType: 'image', bounds: [0, 0, 10, 10], src: 'broken.png', fit }] }
    await expect(createOfficeKitEngine().buildDeck({ deck: deck(), pages: [page] }, ctx({ loadMedia: async () => Uint8Array.of(1, 2, 3) }))).rejects.toThrow(/第 1 页.*broken/)
  })

  it('非法 custom cropShape 带页码与元素 ID 阻断', async () => {
    const page = {
      elements: [{
        elementId: 'bad-crop', elementType: 'image', bounds: [0, 0, 100, 100], src: 'media/pixel.png', fit: 'fill',
        cropShape: { shapeName: 'custom', viewBox: [100, 100], path: 'M 0 0 L nope' }
      }]
    } as Page
    const engine = createOfficeKitEngine()
    await expect(engine.buildDeck({ deck: deck(), pages: [page] }, ctx({
      loadMedia: async () => Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
    }))).rejects.toThrow(/第 1 页.*bad-crop/)
  })
})

function pageWithFont(fontFamily?: unknown): Page {
  return {
    elements: [{
      elementId: 'copy', elementType: 'text', bounds: [20, 20, 500, 80],
      content: { text: '中文 ABC 123', fontSize: 24, ...(fontFamily !== undefined ? { fontFamily } : {}) }
    }]
  }
}
