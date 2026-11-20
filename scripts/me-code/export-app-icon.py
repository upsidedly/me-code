"""Export Me Code's monochrome T3 mark for macOS and the web."""

import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets/me-code"
PUBLIC = ROOT / "apps/web/public"
NATIVE_ICON_NAME = "MeCodeMonochrome"
VIEW_BOX = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">'


def render_png(svg, pixels, output):
    subprocess.run(
        ["rsvg-convert", "--width", str(pixels), "--height", str(pixels), "--output", str(output)],
        input=svg.encode("utf-8"),
        check=True,
    )


def main():
    original = ET.parse(ROOT / "assets/prod/app-icon.icon/Assets/text.svg")
    outline = original.getroot().find("{http://www.w3.org/2000/svg}path").attrib["d"]
    glyph = f'<path fill="#090909" d="{outline}" transform="translate(1.27 -1.48)"/>'
    foreground = f"{VIEW_BOX}\n{glyph}\n</svg>\n"
    web = f'{VIEW_BOX}\n<rect width="128" height="128" rx="22" fill="white"/>\n{glyph}\n</svg>\n'

    iconset = ASSETS / "Me Code.iconset"
    iconset.mkdir(exist_ok=True)
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            suffix = "@2x" if scale == 2 else ""
            render_png(web, size * scale, iconset / f"icon_{size}x{size}{suffix}.png")

    # macOS applies its own mask and material to the native background.
    composer = ASSETS / f"{NATIVE_ICON_NAME}.icon"
    (composer / "Assets").mkdir(parents=True, exist_ok=True)
    (composer / "Assets/artwork.svg").write_text(foreground)
    (composer / "icon.json").write_text(json.dumps({
        "fill": {"solid": "display-p3:1,1,1,1"},
        "groups": [{
            "layers": [{
                "glass": False,
                "image-name": "artwork.svg",
                "name": "T3",
                "position": {"scale": 8, "translation-in-points": [0, 0]},
            }],
            "shadow": {"kind": "neutral", "opacity": 0},
            "translucency": {"enabled": False, "value": 0},
        }],
        "supported-platforms": {"squares": "shared"},
    }, indent=2) + "\n")
    native = ASSETS / "native-icon"
    native.mkdir(exist_ok=True)
    environment = {**os.environ, "DEVELOPER_DIR": os.environ.get(
        "DEVELOPER_DIR", "/Applications/Xcode.app/Contents/Developer"
    )}
    subprocess.run([
        "xcrun", "actool", str(composer), "--compile", str(native), "--platform", "macosx",
        "--target-device", "mac", "--minimum-deployment-target", "13.0", "--app-icon", NATIVE_ICON_NAME,
        "--output-partial-info-plist", str(native / "icon-info.plist"),
    ], env=environment, check=True)
    shutil.copyfile(native / f"{NATIVE_ICON_NAME}.icns", ASSETS / "app-icon.icns")

    for size, name in (
        (16, "favicon-16x16.png"), (32, "favicon-32x32.png"),
        (180, "apple-touch-icon.png"), (192, "icon-192x192.png"), (512, "icon-512x512.png"),
    ):
        render_png(web, size, PUBLIC / name)
    frames = [(size, (iconset / f"icon_{size}x{size}.png").read_bytes()) for size in (16, 32, 256)]
    directory = struct.pack("<HHH", 0, 1, len(frames))
    offset = 6 + 16 * len(frames)
    for size, png in frames:
        directory += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset)
        offset += len(png)
    (PUBLIC / "favicon.ico").write_bytes(directory + b"".join(png for _, png in frames))
    print("Exported Me Code native, web and project icons")


if __name__ == "__main__":
    main()
