"""Build the bundled fallback for CJK names in evidence PDFs.

From the repo root, with fonttools installed:
python3 scripts/build-pdf-fallback.py /path/to/NotoSansCJK-Regular.ttc
Source: https://github.com/notofonts/noto-cjk/tree/main/Sans/OTC
The SIL OFL 1.1 license accompanies the derived font in export/fonts.
"""
from pathlib import Path
import sys
from fontTools import subset
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable

# Same CFF to TrueType outline conversion used in CapRadar.
def to_truetype(font: TTFont) -> None:
    """Replace CFF cubic outlines with TrueType quadratic outlines."""
    order = font.getGlyphOrder()
    glyph_set = font.getGlyphSet()
    glyf = newTable("glyf")
    glyf.glyphOrder = order
    glyf.glyphs = {}
    for name in order:
        pen = TTGlyphPen(glyph_set)
        glyph_set[name].draw(Cu2QuPen(pen, 1.0, reverse_direction=True))
        glyf.glyphs[name] = pen.glyph()
    # A small embedded subset can use short loca offsets even when the source
    # uses long offsets. Each glyph must start at an even byte for both forms.
    glyf.padding = 2
    font["glyf"] = glyf
    font["loca"] = newTable("loca")
    font["maxp"] = newTable("maxp")
    font["maxp"].tableVersion = 0x00010000
    for attr in ("maxZones", "maxTwilightPoints", "maxStorage", "maxFunctionDefs", "maxInstructionDefs",
                 "maxStackElements", "maxSizeOfInstructions", "maxComponentElements"):
        setattr(font["maxp"], attr, 0)
    font["maxp"].maxZones = 1
    font["maxp"].numGlyphs = len(order)
    del font["CFF "]
    if "VORG" in font:
        del font["VORG"]
    font["head"].glyphDataFormat = 0
    font["post"].formatType = 2.0
    font["post"].extraNames = []
    font["post"].mapping = {}
    font["post"].glyphOrder = order
    font.sfntVersion = "\x00\x01\x00\x00"




def main(filename: str) -> None:
    font = TTFont(filename, fontNumber=0, recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.name_IDs = [0, 1, 2, 4, 6, 13, 14]
    cutter = subset.Subsetter(options)
    # Document labels are known at build time. Jira names need the full repertoire.
    cutter.populate(unicodes=font.getBestCmap().keys())
    cutter.subset(font)
    to_truetype(font)
    for table in ("GSUB", "GPOS", "GDEF", "BASE", "DSIG", "vhea", "vmtx"):
        if table in font:
            del font[table]
    for record in font["name"].names:
        if record.nameID in (1, 4, 6):
            record.string = ("RadarEvidenceCJK" if record.nameID == 6 else "Radar Evidence CJK").encode(record.getEncoding())
    path = Path("static/app/src/export/fonts/EvidenceCJK.ttf")
    font.save(path)
    with TTFont(path) as output:
        if any(offset % 2 for offset in output["loca"].locations):
            raise ValueError("The PDF subset requires word-aligned glyphs")


if __name__ == "__main__":
    main(sys.argv[1])
