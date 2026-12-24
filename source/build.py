"""The letters of the profile art, taken from the portfolio so both sites share them. Run it
only when they change there; the hole comes from cut.py, and the renderer (../render-profile.mjs) reads the output and needs nothing but Node.

    python3 -P source/build.py <portfolio checkout> <Fraunces.ttf>

Fraunces.ttf is the variable upright from github.com/googlefonts/fraunces (OFL).
Needs fonttools and brotli.
"""
import base64
import io
import json
import sys
from pathlib import Path
from string import ascii_letters, ascii_lowercase

from fontTools import subset
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).parent
portfolio, fraunces = Path(sys.argv[1]), sys.argv[2]
owner_font = portfolio / "public/fonts/Fraunces-Name.woff2"
label_font = portfolio / "public/fonts/SpaceGrotesk-var.woff2"
mono_font = portfolio / "public/fonts/DMMono-Regular.woff2"

DISPLAY = {"opsz": 144, "wght": 600}


def cut(source, axes, text):
    # keeps the date of the source, so the same letters always give the same file
    font = TTFont(source, recalcTimestamp=False)
    if "fvar" in font:
        present = {a.axisTag for a in font["fvar"].axes}
        font = instantiateVariableFont(font, {k: v for k, v in {"SOFT": 0, "WONK": 0, **axes}.items() if k in present})
    options = subset.Options()
    options.layout_features = ["kern"]
    options.name_IDs = [0, 13, 14]
    options.hinting = False
    options.notdef_outline = False
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    return font


def kerning(font, left, right):
    if "GPOS" not in font:
        return 0
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for table in lookup.SubTable:
            table = getattr(table, "ExtSubTable", table)
            if table.LookupType != 2 or left not in table.Coverage.glyphs:
                continue
            if table.Format == 1:
                for pair in table.PairSet[table.Coverage.glyphs.index(left)].PairValueRecord:
                    if pair.SecondGlyph == right:
                        return pair.Value1.XAdvance if pair.Value1 else 0
            else:
                first = table.ClassDef1.classDefs.get(left, 0)
                second = table.ClassDef2.classDefs.get(right, 0)
                value = table.Class1Record[first].Class2Record[second].Value1
                return getattr(value, "XAdvance", 0) if value else 0
    return 0


def word(source, axes, text, tracking=0.0):
    """The embedded font, plus where each letter stands and its outline, in ems."""
    font = cut(source, axes, text)
    em = font["head"].unitsPerEm
    glyphs, cmap, metrics = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    x, letters, before = 0, [], None
    for char in text:
        name = cmap[ord(char)]
        if before:
            x += kerning(font, before, name) + tracking * em
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.4f}".rstrip("0").rstrip("."))
        glyphs[name].draw(TransformPen(pen, (1 / em, 0, 0, -1 / em, x / em, 0)))
        letters.append({"char": char, "x": round(x / em, 4), "d": pen.getCommands()})
        x += metrics[name][0]
        before = name
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out)
    return {"font": base64.b64encode(out.getvalue()).decode(), "width": round(x / em, 4), "letters": letters}


def alphabet(source, axes, chars):
    """The embedded font for text that changes, with how far each character advances, in ems."""
    font = cut(source, axes, chars)
    em, cmap, metrics = font["head"].unitsPerEm, font.getBestCmap(), font["hmtx"]
    wide = {char: round(metrics[cmap[ord(char)]][0] / em, 4) for char in chars}
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out)
    return {"font": base64.b64encode(out.getvalue()).decode(), "wide": wide}


type_ = {
    "owner": word(owner_font, DISPLAY, "Thiago Araújo.", -0.03),
    "thiago": word(owner_font, DISPLAY, "Thiago", -0.03),
    "araujo": word(owner_font, DISPLAY, "Araújo.", -0.03),
    # every character a number, a label or a language may need, not only today's
    "figures": alphabet(fraunces, DISPLAY, "0123456789.,"),
    "title": alphabet(fraunces, DISPLAY, "".join(sorted(set("Products Intelligence Agents and machines")))),
    "label": alphabet(label_font, {"wght": 500}, " %+#.,-0123456789" + ascii_letters + "çãõáéíóúê"),
    "mono": alphabet(mono_font, {}, " ./" + ascii_lowercase),
}
(HERE / "type.json").write_text(json.dumps(type_, ensure_ascii=False, indent=1) + "\n")
