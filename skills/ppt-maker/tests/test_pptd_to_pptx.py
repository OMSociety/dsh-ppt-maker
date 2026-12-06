#!/usr/bin/env python3
"""pptd_to_pptx.py 行为测试：fit/crop 渲染链、line 坐标映射、table 最小样式映射、
dropped 降级清单、空 deck fail-fast、形状映射名。

数学部分走纯函数单测；渲染链与 XML 结果走夹具端到端（临时目录造 deck，解导出 XML）。
"""
import contextlib
import importlib.util
import io
import re
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from unittest.mock import patch

from PIL import Image


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "pptd_to_pptx.py"
SPEC = importlib.util.spec_from_file_location("pptd_to_pptx", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)

A = "http://schemas.openxmlformats.org/drawingml/2006/main"
P = "http://schemas.openxmlformats.org/presentationml/2006/main"

THEME = """size: [960, 540]
theme:
  colors:
    primary: "#0066B3"
    accent: "#FFC300"
  textStyles:
    body: {fontSize: 20, color: "$primary", bold: true}
  tableStyles:
    default:
      cellStyle: {fontSize: 12}
      firstRowStyle: {fontSize: 20, bold: true, fill: {type: solid, color: "$accent"}}
pages:
  - pages/p1.page
"""


def write_deck(root, page_body, theme=THEME):
    root = Path(root)
    (root / "pages").mkdir(parents=True, exist_ok=True)
    (root / "media").mkdir(exist_ok=True)
    Image.new("RGB", (400, 200), (255, 0, 0)).save(root / "media" / "wide.png")
    (root / "deck.pptd").write_text(theme, encoding="utf-8")
    (root / "pages" / "p1.page").write_text(page_body, encoding="utf-8")
    return root


def run_main(root):
    out = Path(root) / "out.pptx"
    err = io.StringIO()
    with patch.object(
        MODULE.sys,
        "argv",
        ["pptd_to_pptx.py", str(Path(root) / "deck.pptd"), "-o", str(out), "--force"],
    ), contextlib.redirect_stderr(err):
        MODULE.main()
    return out, err.getvalue()


def slide_root(path):
    with zipfile.ZipFile(path) as archive:
        return ET.fromstring(archive.read("ppt/slides/slide1.xml"))


def first_pic(root):
    return root.find(f".//{{{P}}}pic")


def src_rect(pic):
    return pic.find(f".//{{{P}}}blipFill/{{{A}}}srcRect")


class FitMathTests(unittest.TestCase):
    def test_cover_wide_image_crops_left_right(self):
        (left, top, right, bottom), width, height = MODULE._fit_rect(
            400, 200, 200, 200, 0, 0, 0, 0, "cover")
        self.assertAlmostEqual(left, 0.25)
        self.assertAlmostEqual(right, 0.25)
        self.assertEqual((top, bottom), (0, 0))
        self.assertEqual((width, height), (200, 200))

    def test_cover_tall_image_crops_top_bottom(self):
        (left, top, right, bottom), width, height = MODULE._fit_rect(
            100, 200, 200, 200, 0, 0, 0, 0, "cover")
        self.assertAlmostEqual(top, 0.25)
        self.assertAlmostEqual(bottom, 0.25)
        self.assertEqual((left, right), (0, 0))

    def test_cover_with_crop_combines_both(self):
        (left, top, right, bottom), _w, _h = MODULE._fit_rect(
            400, 200, 200, 200, 0, 0.1, 0, 0.1, "cover")
        self.assertAlmostEqual(left, 0.3)
        self.assertAlmostEqual(right, 0.3)
        self.assertAlmostEqual(top, 0.1)
        self.assertAlmostEqual(bottom, 0.1)

    def test_contain_shrinks_box_keeping_ratio(self):
        (_rect, width, height) = MODULE._fit_rect(400, 200, 200, 200, 0, 0, 0, 0, "contain")
        self.assertAlmostEqual(width, 200)
        self.assertAlmostEqual(height, 100)

    def test_fill_keeps_bounds(self):
        (_rect, width, height) = MODULE._fit_rect(400, 200, 200, 200, 0, 0, 0, 0, "fill")
        self.assertEqual((width, height), (200, 200))


class CropFractionTests(unittest.TestCase):
    def test_absent_crop_is_zero(self):
        self.assertEqual(MODULE._crop_fractions(None), (0.0, 0.0, 0.0, 0.0))

    def test_positive_crop_passes_through(self):
        self.assertEqual(MODULE._crop_fractions({"top": 0.1, "left": 0.2}),
                         (0.2, 0.1, 0.0, 0.0))

    def test_negative_outset_is_rejected(self):
        self.assertIsNone(MODULE._crop_fractions({"left": -0.1}))

    def test_degenerate_region_is_rejected(self):
        self.assertIsNone(MODULE._crop_fractions({"left": 0.6, "right": 0.5}))


class ShapeMapTests(unittest.TestCase):
    def test_documented_rt_triangle_resolves(self):
        self.assertIn("rtTriangle", MODULE.SHAPE_MAP)
        self.assertIsNot(MODULE.find_shape("rtTriangle"), MODULE.MSO_SHAPE.RECTANGLE)

    def test_unknown_shape_falls_back_to_rect(self):
        self.assertIs(MODULE.find_shape("notAShapeAtAll"), MODULE.MSO_SHAPE.RECTANGLE)

    def test_shape_map_keys_are_documented(self):
        # 映射表的键必须全部出现在 reference/shapes.md 的枚举名单里；文档外的键
        # 逐个豁免，防止再次出现 rightTriangle 这类静默漂移。
        shapes_md = (Path(__file__).resolve().parents[1] / "reference" / "shapes.md").read_text(encoding="utf-8")
        documented = {m.group(1) for m in re.finditer(r"^\|\s*`?([A-Za-z][A-Za-z0-9]*)`?\s*\|", shapes_md, re.M)}
        documented.discard("shapeName")
        aliases = {"circle"}  # OOXML 记作 ellipse，circle 是常用别名
        undocumented = sorted(set(MODULE.SHAPE_MAP) - aliases - documented)
        self.assertEqual(undocumented, [])


class ExportEndToEndTests(unittest.TestCase):
    IMG = ("elements:\n- elementId: im1\n  elementType: image\n  bounds: [0, 0, 100, 100]\n"
           "  src: media/wide.png\n")

    def test_cover_writes_src_rect(self):
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, self.IMG)
            out, _err = run_main(name)
            rect = src_rect(first_pic(slide_root(out)))
        self.assertIsNotNone(rect)
        self.assertEqual((rect.get("l"), rect.get("r")), ("25000", "25000"))

    def test_contain_shrinks_picture_box(self):
        body = self.IMG.replace("src: media/wide.png", "src: media/wide.png\n  fit: {mode: contain}")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            ext = first_pic(slide_root(out)).find(f".//{{{A}}}ext")
        self.assertEqual((int(ext.get("cx")), int(ext.get("cy"))), (1270000, 635000))

    def test_crop_outset_degrades_with_note(self):
        body = self.IMG.replace("src: media/wide.png", "src: media/wide.png\n  crop: {left: -0.1}")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            _out, err = run_main(name)
        self.assertIn("crop outset", err)

    def test_empty_pages_fail_fast(self):
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, self.IMG, theme=THEME.replace(
                "pages:\n  - pages/p1.page\n", "pages: []\n"))
            with self.assertRaises(SystemExit) as caught:
                run_main(name)
        self.assertNotEqual(caught.exception.code, 0)
        self.assertIn("必须非空", str(caught.exception.code))

    def test_table_header_uses_theme_style(self):
        body = ("elements:\n- elementId: tb1\n  elementType: table\n  bounds: [0, 0, 300, 100]\n"
                "  columnWidths: [0.5, 0.5]\n  rowHeights: [0.5, 0.5]\n  style: \"$default\"\n"
                "  rows:\n    - - {text: H1}\n      - {text: H2}\n    - - {text: a}\n      - {text: b}\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            root = slide_root(out)
        first_row = root.find(f".//{{{A}}}tbl/{{{A}}}tr")
        run_props = first_row.find(f".//{{{A}}}rPr")
        fill = first_row.find(f".//{{{A}}}tcPr/{{{A}}}solidFill/{{{A}}}srgbClr")
        self.assertEqual(run_props.get("sz"), "2000")
        self.assertIsNotNone(fill)
        self.assertEqual(fill.get("val"), "FFC300")

    def test_shape_without_fill_gets_no_fill(self):
        body = ("elements:\n- elementId: s1\n  elementType: shape\n  bounds: [0, 0, 50, 50]\n"
                "  shapeName: rect\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            no_fill = slide_root(out).find(f".//{{{P}}}sp/{{{P}}}spPr/{{{A}}}noFill")
        self.assertIsNotNone(no_fill)

    def test_dropped_reasons_reported(self):
        body = ("elements:\n- elementId: ic1\n  elementType: icon\n  bounds: [0, 0, 20, 20]\n"
                "- elementId: s1\n  elementType: shape\n  bounds: [0, 0, 20, 20]\n"
                "  shapeName: bogusShape\n  opacity: 0.5\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            _out, err = run_main(name)
        self.assertIn("icon/ic1", err)
        self.assertIn("opacity", err)
        self.assertIn("unknown shapeName", err)
        self.assertIn("dropped total:", err)

    def test_preset_crop_shape_and_image_fill(self):
        body = ("elements:\n- elementId: i1\n  elementType: image\n  bounds: [0, 0, 40, 40]\n"
                "  src: media/wide.png\n  cropShape: {shapeName: roundRect, adjustments: [16667]}\n"
                "- elementId: s1\n  elementType: shape\n  bounds: [0, 0, 20, 20]\n"
                "  shapeName: rect\n  fill: {type: image, src: media/wide.png}\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, err = run_main(name)
            geometry = first_pic(slide_root(out)).find(f".//{{{A}}}prstGeom")
        self.assertEqual(geometry.get("prst"), "roundRect")
        self.assertEqual(geometry.find(f"{{{A}}}avLst/{{{A}}}gd").get("fmla"), "val 16667")
        self.assertNotIn("cropShape not supported", err)
        self.assertIn("image fill on shape not supported", err)

    def test_page_notes_flip_and_text_rotation_reported(self):
        page_body = ('notes: "hello"\nelements:\n'
                     '- elementId: s1\n  elementType: shape\n  bounds: [0, 0, 20, 20]\n'
                     '  shapeName: rect\n  flip: [true, false]\n'
                     '- elementId: t1\n  elementType: text\n  bounds: [0, 30, 60, 20]\n'
                     '  rotation: 45\n  content: {text: hi}\n')
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, page_body)
            _out, err = run_main(name)
        self.assertIn("speaker notes", err)
        self.assertIn("flip not supported", err)
        self.assertIn("rotation not supported", err)


class CustomCropAndFontTests(unittest.TestCase):
    def test_custom_trapezoid_preserves_picture_structure(self):
        body = ("elements:\n- elementId: trap\n  elementType: image\n  bounds: [10, 20, 200, 100]\n"
                "  src: media/wide.png\n  crop: {left: 0.1, right: 0.1}\n"
                "  cropShape: {shapeName: custom, viewBox: [100, 100], path: 'M 10 0 L 90 0 L 100 100 L 0 100 Z'}\n"
                "  rotation: 15\n  flip: [true, false]\n"
                "  shadow: {blur: 4, offset: [3, 4], color: '#11223380'}\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            pic = first_pic(slide_root(out))
            with zipfile.ZipFile(out) as archive:
                embedded = [archive.read(item) for item in archive.namelist() if item.startswith("ppt/media/")]
            self.assertIn((Path(name) / "media" / "wide.png").read_bytes(), embedded)
        geometry = pic.find(f".//{{{A}}}custGeom")
        path = geometry.find(f"{{{A}}}pathLst/{{{A}}}path")
        points = path.findall(f"{{{A}}}lnTo/{{{A}}}pt")
        transform = pic.find(f".//{{{A}}}xfrm")
        self.assertEqual((path.get("w"), path.get("h")), ("100000", "100000"))
        self.assertEqual([(p.get("x"), p.get("y")) for p in points],
                         [("90000", "0"), ("100000", "100000"), ("0", "100000")])
        self.assertIsNotNone(src_rect(pic))
        self.assertEqual(transform.get("rot"), "900000")
        self.assertEqual(transform.get("flipH"), "1")
        self.assertIsNone(transform.get("flipV"))
        self.assertIsNotNone(pic.find(f".//{{{A}}}outerShdw"))

    def test_custom_arc_is_emitted_as_cubic_beziers(self):
        body = ("elements:\n- elementId: arc\n  elementType: image\n  bounds: [0, 0, 100, 100]\n"
                "  src: media/wide.png\n"
                "  cropShape: {shapeName: custom, viewBox: [100, 100], path: 'M 0 50 A 50 50 0 0 1 100 50'}\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            root = slide_root(out)
        curves = root.findall(f".//{{{A}}}custGeom//{{{A}}}cubicBezTo")
        self.assertGreaterEqual(len(curves), 2)
        self.assertTrue(all(len(curve.findall(f"{{{A}}}pt")) == 3 for curve in curves))

    def test_invalid_custom_and_unknown_preset_fail_closed(self):
        cases = {
            "path": "cropShape: {shapeName: custom, viewBox: [100, 100], path: 'M 0 0 L nope'}",
            "viewBox": "cropShape: {shapeName: custom, viewBox: [0, 100], path: 'M 0 0 L 1 1'}",
            "preset": "cropShape: {shapeName: bogusShape}",
        }
        for label, crop_shape in cases.items():
            with self.subTest(label=label), tempfile.TemporaryDirectory() as name:
                body = ("elements:\n- elementId: bad\n  elementType: image\n  bounds: [0, 0, 100, 100]\n"
                        f"  src: media/wide.png\n  {crop_shape}\n")
                write_deck(name, body)
                with self.assertRaisesRegex(ValueError, r"p1 image/bad") as caught:
                    run_main(name)
                self.assertIn(label if label != "preset" else "unknown cropShape preset", str(caught.exception))

    def test_font_slots_and_theme_defaults(self):
        body = ("elements:\n"
                "- {elementId: d, elementType: text, bounds: [0, 0, 100, 20], content: {text: default}}\n"
                "- {elementId: s, elementType: text, bounds: [0, 20, 100, 20], content: {text: single, fontFamily: Arial}}\n"
                "- {elementId: e, elementType: text, bounds: [0, 40, 100, 20], content: {text: east, fontFamily: {ea: SimSun}}}\n"
                "- {elementId: l, elementType: text, bounds: [0, 60, 100, 20], content: {text: latin, fontFamily: {latin: Aptos}}}\n"
                "- elementId: table\n  elementType: table\n  bounds: [0, 80, 100, 30]\n"
                "  columnWidths: [1]\n  rowHeights: [1]\n  rows: [[{text: table}]]\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, _err = run_main(name)
            root = slide_root(out)
            with zipfile.ZipFile(out) as archive:
                theme = ET.fromstring(archive.read("ppt/theme/theme1.xml"))
        fonts = [(run.find(f"{{{A}}}rPr/{{{A}}}latin").get("typeface"),
                  run.find(f"{{{A}}}rPr/{{{A}}}ea").get("typeface"))
                 for run in root.findall(f".//{{{A}}}r")]
        self.assertEqual(fonts, [("Calibri", "Microsoft YaHei"), ("Arial", "Arial"),
                                 ("Calibri", "SimSun"), ("Aptos", "Aptos"),
                                 ("Calibri", "Microsoft YaHei")])
        for tag in ("majorFont", "minorFont"):
            group = theme.find(f".//{{{A}}}{tag}")
            self.assertEqual(group.find(f"{{{A}}}latin").get("typeface"), "Calibri")
            self.assertEqual(group.find(f"{{{A}}}ea").get("typeface"), "Microsoft YaHei")

    def test_fill_aspect_ratio_warning_is_non_blocking(self):
        body = ("elements:\n- elementId: fill1\n  elementType: image\n  bounds: [0, 0, 100, 100]\n"
                "  src: media/wide.png\n  fit: {mode: fill}\n"
                "- elementId: quiet\n  elementType: image\n  bounds: [420, 20, 100, 100]\n"
                "  src: media/wide.png\n  crop: {left: 0.25, top: 0, right: 0.25, bottom: 0}\n"
                "  fit: {mode: fill}\n")
        with tempfile.TemporaryDirectory() as name:
            write_deck(name, body)
            out, err = run_main(name)
            self.assertTrue(out.exists())
        self.assertIn("p1 image/fill1", err)
        self.assertIn("50.00%", err)
        self.assertIn("fit:cover", err)
        self.assertIn("fit:contain", err)
        self.assertNotIn("image/quiet", err)


if __name__ == "__main__":
    unittest.main()
