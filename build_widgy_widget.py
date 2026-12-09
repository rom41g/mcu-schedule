"""Build a medium Widgy schedule widget for a group or teacher."""

import argparse
import json
import re
import uuid
import zlib
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SITE = "https://www.mcu-schedule.ru/"
VISIBILITY_ID = str(uuid.uuid5(uuid.NAMESPACE_URL, SITE + "#visible-lessons")).upper()
# Correspond to the mini-app's light and dark themes.
COLORS = {
    "background": ("F5F6F8", "121214"),
    "card": ("FFFFFF", "1C1C1E"),
    "ink": ("1D1D1B", "F5F5F7"),
    "red": ("E30613", "FF3B30"),
    "red_light": ("FEECEB", "402223"),
    "border": ("E8E8ED", "303034"),
    "secondary": ("656568", "A8A8AE"),
}


def dimension(value):
    return {"a": [{"a": value, "b": 0}], "b": 0}


def build_widget(profile, kind):
    palette = {
        key: "hexcol_" + uuid.uuid5(uuid.NAMESPACE_URL, SITE + "#" + key).hex.upper()
        for key in COLORS
    }

    def layer(name, layer_type, x, y, width, height):
        # Widgy normalizes both axes to 1600. Medium widgets are about twice as wide as tall.
        return {
            "s": name, "z": layer_type, "b": dimension(x), "c": dimension(y * 2),
            "d": dimension(width), "e": dimension(height * 2),
        }

    def rectangle(name, x, y, width, height, color, radius=0, row=0):
        shape = {**layer(name, "2", x, y, width, height), "g": palette[color] + "-100"}
        if radius:
            shape["i"] = dimension(radius)
        if row:
            shape["o1"] = {"0": VISIBILITY_ID, "1": 2, "2": f"~r{row}~"}
        return shape

    def javascript(source):
        return {"5": "Javascript", "6": "Async + No main()", "10": source}

    def text_layer(name, source, x, y, width, height, color, weight="Medium"):
        return {
            **layer(name, "1", x, y, width, height),
            "66": [javascript(source)],
            "f": palette[color] + "-100", "1": "AvenirNext-" + weight,
        }

    def label(value):
        return f"sendToWidgy({json.dumps(value, ensure_ascii=False)});"

    def profile_chip_width(value):
        return min(975, max(240, len(value) * 28 + 80))

    source = (ROOT / "widgy-schedule.js").read_text(encoding="utf-8")
    target = json.dumps({"type": kind, "name": profile}, ensure_ascii=False)
    source = re.sub(r"^  const target = .*;$", lambda _: f"  const target = {target};", source, flags=re.M)

    def schedule_output(output):
        return source.replace("  const output = 0;", f"  const output = {json.dumps(output)};", 1)

    date_script = (
        'sendToWidgy(new Intl.DateTimeFormat("ru-RU", {timeZone:"Europe/Moscow", '
        'weekday:"short",day:"2-digit",month:"2-digit"}).format(new Date()));'
    )
    chip_width = profile_chip_width(profile)
    # Text layers fetch their own value. The variable only controls empty cards.
    layers = [
        {
            **layer("Логотип", "5", 62, 24, 126, 116),
            "1": "Javascript [Async + No main()]", "22": label(SITE + "logo.png"),
        },
        text_layer("Название", label("МГПУ • ИИЯ"), 220, 23, 975, 64, "ink", "Bold"),
        text_layer("Профиль", label(profile), 243, 93, chip_width - 44, 49, "red", "DemiBold"),
        text_layer("Дата", date_script, 1205, 58, 324, 58, "red", "DemiBold"),
        rectangle("Профиль · фон", 220, 89, chip_width, 58, "red_light", 40),
        rectangle("Линия", 0, 162, 1600, 8, "red"),
        rectangle("Шапка", 0, 0, 1600, 162, "card"),
    ]
    for row in range(4):
        y = 191 + row * 137
        layers.extend([
            text_layer(f"Занятие {row + 1}", schedule_output(row),
                       111, y + 32, 1370, 58, "ink"),
            rectangle(f"Карточка {row + 1}", 73, y + 2, 1460, 119, "card", 16, row),
            rectangle(f"Рамка {row + 1}", 71, y, 1464, 123, "border", 16, row),
            rectangle(f"Акцент {row + 1}", 59, y, 1476, 123, "red", 16, row),
        ])

    layers.extend([
        text_layer("Статус расписания", schedule_output("footer"), 111, 730, 1380, 41, "secondary"),
        rectangle("Фон", 0, 0, 1600, 800, "background"),
    ])
    for ident, item in enumerate(reversed(layers), start=1):
        item["d0"] = ident

    return {
        "0": 27, "1": layers, "3": f"МГПУ · {profile}", "5": "Расписание МГПУ",
        "6": 1, "a2": len(layers) + 1, "20": False, "21": False, "29": True,
        "36": [
            {
                "0": VISIBILITY_ID, "1": "visible_lessons", "2": 0,
                "3": {
                    **layer("Видимость карточек", "1", 0, 0, 800, 100),
                    "d0": -1, "66": [javascript(schedule_output("visibility"))],
                },
            }
        ],
        "android": 1, "2": [
            f"{palette[key]}-{light}FF{dark}FF" for key, (light, dark) in COLORS.items()
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", nargs="?", default="ПОЕ-252")
    parser.add_argument("--type", choices=("group", "teacher"), default="group")
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "mgpu-schedule.widgy")
    parser.add_argument("--json", action="store_true", help="also save the JSON import format")
    args = parser.parse_args()

    supported = json.loads((ROOT / "data" / "index.json").read_text(encoding="utf-8"))
    directory = "teachers" if args.type == "teacher" else "groups"
    names = {
        re.sub(r"\s*\((?:замена|зам\.?)\)|\s+_.*_$", "", name, flags=re.I).strip().upper()
        for name in supported[directory]
    }
    if args.profile.strip().upper() not in names:
        parser.error(f"Расписание для «{args.profile}» не найдено")

    widget = build_widget(args.profile.strip(), args.type)
    payload = json.dumps(widget, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressor = zlib.compressobj(level=9, wbits=-15)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_bytes(compressor.compress(payload) + compressor.flush())
    if args.json:
        args.output.with_suffix(".json").write_bytes(payload)
    print(args.output)


if __name__ == "__main__":
    main()
