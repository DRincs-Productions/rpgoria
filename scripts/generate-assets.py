"""Draw the original pixel art of the playgrounds (RPGoria and Scrolloria).

Usage: python scripts/generate-assets.py <output folder> [rpg|scroll]
It needs Pillow. The images are generated, so they have no third-party license.
"""

import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw

TILE = 16
DIRECTIONS = ["down", "left", "right", "up"]
OUTLINE = (43, 33, 56, 255)
SKIN = (246, 202, 159, 255)
SKIN_SHADE = (222, 164, 124, 255)
CLEAR = (0, 0, 0, 0)

CHARACTERS = {
    "mc": {"hair": (92, 58, 40), "shirt": (52, 120, 200), "legs": (54, 58, 92), "long": False},
    "emma": {"hair": (214, 120, 52), "shirt": (196, 64, 96), "legs": (122, 48, 88), "long": True},
    "liam": {"hair": (48, 48, 64), "shirt": (76, 150, 90), "legs": (96, 72, 56), "long": False},
    "nora": {"hair": (232, 206, 120), "shirt": (150, 110, 200), "legs": (70, 66, 110), "long": True},
}


def shade(color, amount):
    return tuple(max(0, min(255, c + amount)) for c in color[:3]) + (255,)


def draw_character(look, direction, step, breath):
    """A 16x24 frame. step: 0 still, 1 left foot forward, 2 right foot forward."""
    if direction == "right":
        return draw_character(look, "left", step, breath).transpose(Image.FLIP_LEFT_RIGHT)
    image = Image.new("RGBA", (16, 24), CLEAR)
    draw = ImageDraw.Draw(image)
    hair, shirt, legs = (shade(look[k], 0) for k in ("hair", "shirt", "legs"))
    bob = 1 if step or breath else 0
    side = direction == "left"

    # Legs: they do not move with the body.
    left, right = (5, 8) if not side else (6, 7)
    for i, x in enumerate((left, right)):
        lifted = step == i + 1
        shift = 0
        if side and step:
            shift = -2 if lifted else 1
        bottom = 21 if lifted else 22
        draw.rectangle((x + shift, 17, x + shift + 2, bottom), fill=legs)
        draw.rectangle((x + shift, bottom, x + shift + 2, bottom), fill=shade(look["legs"], -30))

    # Body and arms.
    y = 11 + bob
    draw.rectangle((4, y, 11, 17), fill=shirt)
    draw.rectangle((4, 17, 11, 17), fill=shade(look["shirt"], -35))
    if side:
        swing = {0: 0, 1: 1, 2: -1}[step]
        draw.rectangle((7 + swing, y + 1, 8 + swing, y + 4), fill=shade(look["shirt"], -25))
        draw.point((7 + swing, y + 5), fill=SKIN)
    else:
        for i, x in enumerate((3, 12)):
            up = 1 if step == i + 1 else 0
            draw.rectangle((x, y + 1, x, y + 4 - up), fill=shade(look["shirt"], -25))
            draw.point((x, y + 5 - up), fill=SKIN)

    # Head.
    top = 2 + bob
    draw.rounded_rectangle((3, top, 12, top + 9), 3, fill=SKIN)
    if direction == "down":
        draw.rectangle((4, top, 11, top + 2), fill=hair)
        draw.rectangle((3, top + 1, 3, top + 5), fill=hair)
        draw.rectangle((12, top + 1, 12, top + 5), fill=hair)
        draw.point([(6, top + 5), (9, top + 5), (6, top + 6), (9, top + 6)], fill=OUTLINE)
        draw.point([(5, top + 7), (10, top + 7)], fill=SKIN_SHADE)
        if look["long"]:
            draw.rectangle((2, top + 4, 3, top + 10), fill=hair)
            draw.rectangle((12, top + 4, 13, top + 10), fill=hair)
    elif direction == "up":
        draw.rounded_rectangle((3, top, 12, top + 8), 3, fill=hair)
        if look["long"]:
            draw.rectangle((4, top + 7, 11, top + 12), fill=hair)
    else:
        draw.rectangle((4, top, 11, top + 2), fill=hair)
        draw.rectangle((8, top + 1, 12, top + 7), fill=hair)
        draw.point([(5, top + 5), (5, top + 6)], fill=OUTLINE)
        if look["long"]:
            draw.rectangle((9, top + 6, 13, top + 11), fill=hair)

    # A dark outline around everything.
    result = image.copy()
    for py in range(24):
        for px in range(16):
            if image.getpixel((px, py))[3]:
                continue
            near = ((px + 1, py), (px - 1, py), (px, py + 1), (px, py - 1))
            if any(
                0 <= x < 16 and 0 <= y < 24 and image.getpixel((x, y))[3] for x, y in near
            ):
                result.putpixel((px, py), OUTLINE)
    return result


def make_character(folder, name, look):
    walk = [(1, 0), (0, 0), (2, 0), (0, 0)]
    idle = [(0, 0), (0, 1)]
    sheet = Image.new("RGBA", (16 * 6, 24 * 4), CLEAR)
    frames, animations = {}, {}
    for row, direction in enumerate(DIRECTIONS):
        for kind, poses, offset in (("walk", walk, 0), ("idle", idle, 4)):
            names = []
            for i, (step, breath) in enumerate(poses):
                x, y = (offset + i) * 16, row * 24
                sheet.paste(draw_character(look, direction, step, breath), (x, y))
                frame = f"{name}_{kind}_{direction}_{i}"
                frames[frame] = {
                    "frame": {"x": x, "y": y, "w": 16, "h": 24},
                    "sourceSize": {"w": 16, "h": 24},
                    "spriteSourceSize": {"x": 0, "y": 0, "w": 16, "h": 24},
                }
                names.append(frame)
            animations[f"{kind}_{direction}"] = names
    sheet.save(folder / f"{name}.png")
    write_json(
        folder / f"{name}.json",
        {
            "frames": frames,
            "animations": animations,
            "meta": {
                "image": f"{name}.png",
                "format": "RGBA8888",
                "size": {"w": sheet.width, "h": sheet.height},
                "scale": "1",
            },
        },
    )


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")


# --- Tiles ------------------------------------------------------------------------------------


def speckled(base, spots, seed):
    rng = random.Random(seed)
    tile = Image.new("RGBA", (TILE, TILE), shade(base, 0))
    for _ in range(spots):
        x, y = rng.randrange(TILE), rng.randrange(TILE)
        tile.putpixel((x, y), shade(base, rng.choice((-14, -9, 10))))
    return tile


def make_tiles():
    grass = (112, 176, 92)
    tiles = [("grass", speckled(grass, 14, 1), False)]

    tile = speckled(grass, 10, 2)
    draw = ImageDraw.Draw(tile)
    for x, y, color in ((4, 5, (250, 236, 130)), (11, 10, (244, 160, 190))):
        draw.point([(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], fill=color)
        draw.point((x, y), fill=(255, 255, 255))
    tiles.append(("flowers", tile, False))

    tiles.append(("path", speckled((214, 186, 138), 18, 3), False))

    tile = Image.new("RGBA", (TILE, TILE), (74, 138, 206, 255))
    draw = ImageDraw.Draw(tile)
    for x, y in ((2, 4), (9, 8), (4, 13)):
        draw.line((x, y, x + 4, y), fill=(136, 190, 236))
    tiles.append(("water", tile, True))

    tile = Image.new("RGBA", (TILE, TILE), (178, 74, 66, 255))
    draw = ImageDraw.Draw(tile)
    for row in range(4):
        draw.line((0, row * 4 + 3, 15, row * 4 + 3), fill=(136, 50, 52))
        for x in range(2 if row % 2 else 6, 16, 8):
            draw.line((x, row * 4, x, row * 4 + 2), fill=(152, 58, 56))
    tiles.append(("roof", tile, True))

    wall = Image.new("RGBA", (TILE, TILE), (236, 218, 184, 255))
    draw = ImageDraw.Draw(wall)
    draw.rectangle((0, 0, 15, 1), fill=(120, 82, 58))
    draw.rectangle((0, 14, 15, 15), fill=(150, 134, 118))
    tiles.append(("wall", wall, True))

    tile = wall.copy()
    draw = ImageDraw.Draw(tile)
    draw.rectangle((4, 4, 11, 11), fill=(120, 82, 58))
    draw.rectangle((5, 5, 10, 10), fill=(150, 210, 234))
    draw.line((5, 9, 9, 5), fill=(220, 244, 250))
    tiles.append(("window", tile, True))

    tile = wall.copy()
    draw = ImageDraw.Draw(tile)
    draw.rectangle((3, 2, 12, 15), fill=(96, 62, 44))
    draw.rectangle((4, 3, 11, 15), fill=(150, 98, 62))
    draw.point((10, 9), fill=(250, 220, 110))
    tiles.append(("door", tile, False))

    tile = Image.new("RGBA", (TILE, TILE), (190, 140, 92, 255))
    draw = ImageDraw.Draw(tile)
    for y in (3, 7, 11, 15):
        draw.line((0, y, 15, y), fill=(162, 114, 74))
    draw.point([(5, 1), (12, 5), (3, 9), (10, 13)], fill=(162, 114, 74))
    tiles.append(("floor", tile, False))

    tiles.append(("dark", Image.new("RGBA", (TILE, TILE), (38, 32, 48, 255)), True))

    tile = tiles[8][1].copy()
    draw = ImageDraw.Draw(tile)
    draw.rectangle((0, 1, 15, 14), fill=(176, 66, 84))
    draw.rectangle((2, 3, 13, 12), outline=(236, 190, 120))
    tiles.append(("rug", tile, False))

    tile = tiles[8][1].copy()
    draw = ImageDraw.Draw(tile)
    draw.rectangle((1, 2, 14, 11), fill=(134, 88, 56), outline=(88, 56, 40))
    draw.rectangle((2, 12, 3, 15), fill=(88, 56, 40))
    draw.rectangle((12, 12, 13, 15), fill=(88, 56, 40))
    draw.ellipse((6, 4, 10, 8), fill=(236, 236, 240))
    tiles.append(("table", tile, True))

    return tiles


def make_tree():
    tree = Image.new("RGBA", (24, 36), CLEAR)
    draw = ImageDraw.Draw(tree)
    draw.rectangle((10, 24, 13, 34), fill=(116, 78, 52), outline=OUTLINE)
    draw.ellipse((1, 1, 22, 27), fill=(58, 122, 72), outline=OUTLINE)
    draw.ellipse((4, 4, 16, 16), fill=(82, 152, 86))
    draw.ellipse((7, 6, 12, 11), fill=(112, 180, 104))
    return tree


def make_sign():
    sign = Image.new("RGBA", (16, 16), CLEAR)
    draw = ImageDraw.Draw(sign)
    draw.rectangle((7, 9, 8, 15), fill=(116, 78, 52), outline=OUTLINE)
    draw.rectangle((1, 1, 14, 10), fill=(190, 140, 92), outline=OUTLINE)
    draw.line((4, 4, 11, 4), fill=(96, 62, 44))
    draw.line((4, 7, 9, 7), fill=(96, 62, 44))
    return sign


def make_marker():
    marker = Image.new("RGBA", (16, 16), CLEAR)
    draw = ImageDraw.Draw(marker)
    for color, inset in ((OUTLINE, 1), ((255, 236, 130, 255), 2)):
        low, high = inset, 15 - inset
        for x, dx in ((low, 1), (high, -1)):
            for y, dy in ((low, 1), (high, -1)):
                draw.line((x, y, x + 3 * dx, y), fill=color)
                draw.line((x, y, x, y + 3 * dy), fill=color)
    return marker


# Larger than the screen (20 x 12 cells), so that the camera moves.
VILLAGE = [
    "gggggggggggggggggwwwwwwggggggggggggggggg",
    "gfgggggggggfggggwwwwwwwggfgggggggggggggg",
    "gggrrrrrggggggggggwwwwwggggggggggfgggggg",
    "gggrrrrrgggggggfggwwwwwggggfgggggggggggg",
    "gggaiadaggggggggggwwwwwggggggggggggggggg",
    "ggggggpggfgggggggggwwwwgggggggfggggggggg",
    "gfggggppppppppppgggggggggggggggggggggggg",
    "ggggggpggggggggpggggggggggggggggggggfggg",
    "ggggggpgggfggggpggfggggggggggggggggggggg",
    "gggfggppppppppppppppppppppppppppppgggggg",
    "ggggggggggpggggggfgggggggggggggggpgggggg",
    "ggfgggggggpggggggggggggggggggggggpgggfgg",
    "ggggggggggpgggggwwwwggggfggfgggggpgggggg",
    "ggggggfgggpggggwwwwwwwggggggggfggpgggggg",
    "ggggggggggpgggwwwwwwwwwgggfggggggpgggggg",
    "ggggfgggggpgggwwwwwwwwwggggggggfgpgggggg",
    "ggggggggggpggggwwwwwwwgggggggfgggpgggggg",
    "ggggggggggpggggggwwwggggggfggggggpggfggg",
    "ggfgggggggpgggggggggfggggggggggggpgggggg",
    "ggggggggggpggggggggggggggggggggggpgggggg",
    "ggggggggggppppppppppppppppppppppppgggggg",
    "gggggggggggggggfgggggggggggggggggggggggg",
    "ggggggfgggggggggggggggggggggfggggggggggg",
    "gggggggggggggggggggggggggggggggggggggggg",
]
HOUSE = [
    "xxxxxxxxxxxxxxxxxxxx",
    "xxxxxxxxxxxxxxxxxxxx",
    "xxxxxxaiaaaiaaxxxxxx",
    "xxxxxxlllllltlxxxxxx",
    "xxxxxxllllllllxxxxxx",
    "xxxxxxllkkkkllxxxxxx",
    "xxxxxxllkkkkllxxxxxx",
    "xxxxxxllllllllxxxxxx",
    "xxxxxxllllllllxxxxxx",
    "xxxxxxxxxlxxxxxxxxxx",
    "xxxxxxxxxxxxxxxxxxxx",
    "xxxxxxxxxxxxxxxxxxxx",
]
LEGEND = dict(zip("gfpwraidlxkt", range(1, 13)))


def make_map(folder, name, rows, tiles, entrances):
    write_json(
        folder / f"{name}.json",
        {
            "type": "map",
            "version": "1.10",
            "tiledversion": "1.11.0",
            "orientation": "orthogonal",
            "renderorder": "right-down",
            "infinite": False,
            "width": len(rows[0]),
            "height": len(rows),
            "tilewidth": TILE,
            "tileheight": TILE,
            "nextlayerid": 3,
            "nextobjectid": 10,
            "layers": [
                {
                    "id": 1,
                    "name": "ground",
                    "type": "tilelayer",
                    "width": len(rows[0]),
                    "height": len(rows),
                    "x": 0,
                    "y": 0,
                    "opacity": 1,
                    "visible": True,
                    "data": [LEGEND[char] for row in rows for char in row],
                },
                {
                    "id": 2,
                    "name": "entrances",
                    "type": "objectgroup",
                    "x": 0,
                    "y": 0,
                    "opacity": 1,
                    "visible": True,
                    "objects": [
                        {
                            "id": i + 1,
                            "name": room,
                            "type": "",
                            "x": x * TILE,
                            "y": y * TILE,
                            "width": TILE,
                            "height": TILE,
                            "rotation": 0,
                            "visible": True,
                        }
                        for i, (room, x, y) in enumerate(entrances)
                    ],
                },
            ],
            "tilesets": [
                {
                    "firstgid": 1,
                    "name": "tiles",
                    "image": "tiles.png",
                    "imagewidth": TILE * len(tiles),
                    "imageheight": TILE,
                    "columns": len(tiles),
                    "tilecount": len(tiles),
                    "tilewidth": TILE,
                    "tileheight": TILE,
                    "margin": 0,
                    "spacing": 0,
                    "tiles": [
                        {
                            "id": i,
                            "properties": [{"name": "collides", "type": "bool", "value": True}],
                        }
                        for i, (_, _, solid) in enumerate(tiles)
                        if solid
                    ],
                }
            ],
        },
    )


# --- Side view --------------------------------------------------------------------------------


def make_scroll(folder):
    sky = Image.new("RGBA", (320, 180))
    draw = ImageDraw.Draw(sky)
    for y in range(180):
        t = y / 179
        draw.line((0, y, 319, y), fill=(int(112 + 130 * t), int(168 + 50 * t), int(226 - 30 * t)))
    draw.ellipse((236, 22, 266, 52), fill=(255, 240, 190))
    sky.save(folder / "sky.png")

    # The layers are repeated horizontally: the shapes must continue on the other side.
    for name, color, base, seed in (
        ("hills-far", (128, 164, 176), 92, 4),
        ("hills-near", (94, 146, 116), 118, 9),
    ):
        image = Image.new("RGBA", (320, 180), CLEAR)
        draw = ImageDraw.Draw(image)
        rng = random.Random(seed)
        for x in range(0, 320, 64):
            radius = rng.randrange(44, 68)
            for offset in (-320, 0, 320):
                center = x + 32 + offset
                draw.ellipse(
                    (center - radius, base, center + radius, base + radius * 2), fill=color
                )
        draw.rectangle((0, base + 44, 319, 179), fill=color)
        image.save(folder / f"{name}.png")

    ground = Image.new("RGBA", (64, 36), (150, 106, 74, 255))
    draw = ImageDraw.Draw(ground)
    rng = random.Random(5)
    for _ in range(40):
        x, y = rng.randrange(62), rng.randrange(10, 36)
        draw.rectangle((x, y, x + 1, y), fill=rng.choice(((126, 86, 60), (172, 128, 92))))
    draw.rectangle((0, 0, 63, 6), fill=(98, 168, 84))
    for x in range(0, 64, 4):
        draw.rectangle((x, 7, x + 1, 7 + rng.randrange(3)), fill=(98, 168, 84))
    draw.line((0, 0, 63, 0), fill=(150, 208, 116))
    ground.save(folder / "ground.png")

    crate = Image.new("RGBA", (24, 24), (176, 124, 74, 255))
    draw = ImageDraw.Draw(crate)
    draw.rectangle((0, 0, 23, 23), outline=OUTLINE)
    draw.rectangle((2, 2, 21, 21), outline=(126, 84, 52))
    draw.line((3, 3, 20, 20), fill=(126, 84, 52), width=2)
    draw.line((20, 3, 3, 20), fill=(126, 84, 52), width=2)
    crate.save(folder / "crate.png")
    make_house().save(folder / "house.png")
    make_house_inside().save(folder / "house-inside.png")
    make_exit().save(folder / "exit.png")


WOOD = (134, 88, 56)
DARK_WOOD = (96, 62, 44)


def draw_window(draw, x, y, width, height):
    draw.rectangle((x, y, x + width, y + height), fill=(150, 210, 234), outline=DARK_WOOD)
    draw.line((x + 2, y + height - 2, x + height - 2, y + 2), fill=(220, 244, 250))
    draw.line((x + width // 2, y, x + width // 2, y + height), fill=DARK_WOOD)
    draw.line((x - 1, y + height + 1, x + width + 1, y + height + 1), fill=DARK_WOOD)


def make_house():
    """The door is in the middle, and is a little higher than the characters."""
    house = Image.new("RGBA", (112, 100), CLEAR)
    draw = ImageDraw.Draw(house)
    draw.rectangle((82, 6, 93, 30), fill=(150, 134, 118), outline=OUTLINE)
    draw.rectangle((80, 3, 95, 8), fill=(120, 106, 96), outline=OUTLINE)
    # Walls.
    draw.rectangle((8, 44, 103, 99), fill=(236, 218, 184), outline=OUTLINE)
    draw.rectangle((9, 94, 102, 98), fill=(150, 134, 118))
    # Roof.
    draw.polygon(((20, 12), (91, 12), (111, 48), (0, 48)), fill=(178, 74, 66), outline=OUTLINE)
    for row in range(5):
        y = 18 + row * 6
        side = 20 - (y - 12) * 20 / 36
        draw.line((side + 1, y, 110 - side, y), fill=(136, 50, 52))
        for x in range(int(side) + (4 if row % 2 else 8), int(110 - side), 9):
            draw.line((x, y + 1, x, y + 5), fill=(152, 58, 56))
    draw.line((0, 48, 111, 48), fill=OUTLINE)
    # Door and windows.
    draw.rectangle((44, 62, 67, 99), fill=DARK_WOOD, outline=OUTLINE)
    draw.rectangle((47, 65, 64, 99), fill=(150, 98, 62))
    for x in (52, 58):
        draw.line((x, 65, x, 99), fill=(126, 82, 52))
    draw.rectangle((61, 82, 62, 84), fill=(250, 220, 110))
    draw_window(draw, 17, 64, 18, 15)
    draw_window(draw, 76, 64, 18, 15)
    return house


def make_house_inside():
    """The whole room: the floor begins at the same height as the ground outside."""
    room = Image.new("RGBA", (400, 180), (226, 204, 168))
    draw = ImageDraw.Draw(room)
    for x in range(0, 400, 16):
        draw.rectangle((x, 0, x + 7, 143), fill=(218, 194, 156))
    draw.rectangle((0, 0, 399, 5), fill=DARK_WOOD)
    draw.rectangle((0, 132, 399, 143), fill=WOOD)
    draw.line((0, 132, 399, 132), fill=(168, 116, 76))
    draw.rectangle((0, 144, 399, 179), fill=(190, 140, 92))
    for i, y in enumerate((144, 151, 159, 169)):
        draw.line((0, y, 399, y), fill=(150, 104, 66))
        for x in range(20 + i * 23 % 50, 400, 50):
            draw.line((x, y, x, y + 8), fill=(162, 114, 74))
    # Windows with curtains.
    for x in (104, 250):
        draw_window(draw, x, 60, 36, 34)
        for side in (x - 5, x + 33):
            draw.rectangle((side, 56, side + 8, 98), fill=(176, 66, 84), outline=OUTLINE)
        draw.rectangle((x - 8, 54, x + 44, 57), fill=DARK_WOOD)
    # Bookcase.
    draw.rectangle((164, 74, 211, 147), fill=WOOD, outline=OUTLINE)
    rng = random.Random(7)
    for y in (78, 95, 112, 129):
        draw.rectangle((168, y, 207, y + 13), fill=(88, 56, 40))
        x = 169
        while x < 202:
            width, height = rng.randrange(2, 5), rng.randrange(8, 12)
            color = rng.choice(((196, 64, 96), (76, 150, 90), (52, 120, 200), (232, 206, 120)))
            draw.rectangle((x, y + 13 - height, x + width, y + 13), fill=color)
            x += width + 1
    # Table with a lamp.
    draw.rectangle((226, 124, 233, 147), fill=DARK_WOOD, outline=OUTLINE)
    draw.rectangle((222, 118, 296, 124), fill=WOOD, outline=OUTLINE)
    draw.rectangle((285, 124, 292, 147), fill=DARK_WOOD, outline=OUTLINE)
    draw.rectangle((239, 108, 241, 118), fill=OUTLINE)
    draw.polygon(((235, 98), (245, 98), (249, 109), (231, 109)), fill=(255, 236, 130), outline=OUTLINE)
    # Bed.
    draw.rectangle((318, 108, 323, 149), fill=DARK_WOOD, outline=OUTLINE)
    draw.rectangle((386, 96, 391, 149), fill=DARK_WOOD, outline=OUTLINE)
    draw.rectangle((323, 128, 386, 143), fill=(236, 236, 240), outline=OUTLINE)
    draw.rectangle((323, 122, 368, 141), fill=(52, 120, 200), outline=OUTLINE)
    draw.rounded_rectangle((370, 119, 385, 129), 3, fill=(250, 250, 252), outline=OUTLINE)
    # A mat shows where the door is.
    draw.rectangle((44, 156, 76, 164), fill=(176, 66, 84), outline=(236, 190, 120))
    return room


def make_exit():
    """A triangle that points out of the screen."""
    triangle = Image.new("RGBA", (15, 10), CLEAR)
    draw = ImageDraw.Draw(triangle)
    draw.polygon(((0, 0), (14, 0), (7, 8)), fill=(255, 236, 130), outline=OUTLINE)
    return triangle


def main():
    folder = Path(sys.argv[1])
    kind = sys.argv[2] if len(sys.argv) > 2 else "rpg"
    folder.mkdir(parents=True, exist_ok=True)
    for name, look in CHARACTERS.items():
        make_character(folder, name, look)
    make_tree().save(folder / "tree.png")
    if kind == "scroll":
        make_scroll(folder)
        return
    make_sign().save(folder / "sign.png")
    make_marker().save(folder / "marker.png")
    tiles = make_tiles()
    sheet = Image.new("RGBA", (TILE * len(tiles), TILE))
    for i, (_, tile, _) in enumerate(tiles):
        sheet.paste(tile, (i * TILE, 0))
    sheet.save(folder / "tiles.png")
    make_map(folder, "village", VILLAGE, tiles, [("default", 6, 6), ("house", 6, 5)])
    make_map(folder, "house", HOUSE, tiles, [("default", 9, 8)])


main()
