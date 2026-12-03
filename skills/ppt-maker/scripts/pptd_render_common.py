import importlib, math, os, re, sys

DEFAULT_LATIN_FONT = "Calibri"
DEFAULT_EA_FONT = "Microsoft YaHei"


def _font_family(value):
    """Resolve FontFamily to (latin, ea), including the two independent defaults."""
    def name(v):
        s = v.strip().strip(chr(34) + chr(39)).strip() if isinstance(v, str) else ""
        return s if s.lower() not in {"serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "default"} else ""
    if isinstance(value, str):
        parts = [s for part in value.split(",") if (s := name(part))]
        if parts:
            return parts[0], parts[1] if len(parts) > 1 else parts[0]
    if isinstance(value, dict):
        latin, ea = name(value.get("latin")), name(value.get("ea"))
        return latin or DEFAULT_LATIN_FONT, ea or latin or DEFAULT_EA_FONT
    return DEFAULT_LATIN_FONT, DEFAULT_EA_FONT


def _image_error(page_no, element_id, message):
    return ValueError(f"p{page_no} image/{element_id}: {message}")


def _vendor_module(name):
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "vendor", "ppt-master"))
    if root not in sys.path:
        sys.path.insert(0, root)
    return importlib.import_module(name)


def _custom_crop_geometry(spec, page_no, element_id):
    """Validate custom ShapeDef and return (viewBox, absolute M/L/C/Z commands)."""
    view_box = spec.get("viewBox")
    if (not isinstance(view_box, (list, tuple)) or len(view_box) != 2 or
            any(isinstance(v, bool) or not isinstance(v, (int, float)) or
                not math.isfinite(v) or v <= 0 for v in view_box)):
        raise _image_error(page_no, element_id,
                           "invalid cropShape.custom viewBox: expected two finite positive numbers")
    path = spec.get("path")
    if not isinstance(path, str) or not path.strip():
        raise _image_error(page_no, element_id, "invalid cropShape.custom path: expected a non-empty string")
    if re.search(r"[Tt]", path):
        raise _image_error(page_no, element_id, "invalid cropShape.custom path: T/t is not supported")
    try:
        paths = _vendor_module("svg_to_pptx.drawingml.paths")
        commands = paths.normalize_path_commands(
            paths.svg_path_to_absolute(paths.parse_svg_path(path)))
    except Exception as exc:
        raise _image_error(page_no, element_id, f"invalid cropShape.custom path: {exc}") from exc
    if not commands:
        raise _image_error(page_no, element_id, "invalid cropShape.custom path: no drawable commands")
    return (float(view_box[0]), float(view_box[1])), commands


def _validate_crop_shape(spec, page_no, element_id):
    """Fail closed on malformed custom paths and unknown DrawingML presets."""
    if spec is None:
        return None, None
    if not isinstance(spec, dict):
        raise _image_error(page_no, element_id, "cropShape must be an object")
    name = spec.get("shapeName", "rect")
    if name == "custom":
        return spec, _custom_crop_geometry(spec, page_no, element_id)
    try:
        registry = _vendor_module("pptx_shapes").get_preset_registry()
        known = name == "circle" or name in registry
    except Exception as exc:
        raise _image_error(page_no, element_id, f"cannot validate cropShape preset {name!r}: {exc}") from exc
    if not known:
        raise _image_error(page_no, element_id, f"unknown cropShape preset {name!r}")
    return spec, None


def _fill_ratio_warning(iw, ih, fr, w, h, mode, page_no, element_id):
    if mode != "fill" or min(iw, ih, w, h) <= 0:
        return
    source_ar = iw * (1.0 - fr[0] - fr[2]) / (ih * (1.0 - fr[1] - fr[3]))
    box_ar = w / h
    difference = abs(box_ar / source_ar - 1.0) * 100.0
    if not 0.99 <= box_ar / source_ar <= 1.01:
        print(f"warning: p{page_no} image/{element_id}: fit:fill source/box aspect-ratio "
              f"difference {difference:.2f}%; artistic stretch is allowed; consider fit:cover "
              "or fit:contain to preserve proportions", file=sys.stderr)
