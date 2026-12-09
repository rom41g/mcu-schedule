"""Build a large Widgy schedule widget for a group or teacher."""

import argparse
import json
import re
import uuid
import zlib
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SITE = "https://www.mcu-schedule.ru/"
VARIABLE_ID = str(uuid.uuid5(uuid.NAMESPACE_URL, SITE + "#schedule")).upper()
# Match the mini-app's light and dark CSS palettes, including its parallel classes.
COLORS = {
    "background": ("F5F6F8", "121214"),
    "card": ("FFFFFF", "1C1C1E"),
    "ink": ("1D1D1B", "F5F5F7"),
    "secondary": ("7A7A7E", "98989E"),
    "border": ("E8E8ED", "2C2C30"),
    "red": ("E30613", "FF3B30"),
    "red_light": ("FEECEB", "402223"),
    "red_border": ("F9BEBF", "492222"),
    "orange": ("E65100", "FF9F0A"),
    "orange_light": ("FFF3E0", "2C2014"),
    "orange_border": ("FFE0B2", "4A331E"),
    "white": ("FFFFFF", "FFFFFF"),
    "shadow": ("0000000A", "00000022"),
}


def dimension(value):
    return {"a": [{"a": value, "b": 0}], "b": 0}


def javascript(source):
    return {"5": "Javascript", "6": "Async + No main()", "10": source}


def visible_when(flag):
    return {"o1": {"0": VARIABLE_ID, "1": 2, "2": f"~{flag}~"}} if flag else {}


def build_widget(profile, kind):
    palette = {
        key: "hexcol_" + uuid.uuid5(uuid.NAMESPACE_URL, SITE + "#" + key).hex.upper()
        for key in COLORS
    }

    def layer(name, layer_type, x, y, width, height):
        return {
            "s": name, "z": layer_type, "b": dimension(x), "c": dimension(y),
            "d": dimension(width), "e": dimension(height),
        }

    def rectangle(name, x, y, width, height, color, radius=0, flag=None):
        shape = {**layer(name, "2", x, y, width, height), "g": palette[color] + "-100"}
        if radius:
            shape["i"] = dimension(radius)
        return {**shape, **visible_when(flag)}

    def text_layer(name, source, x, y, width, height, color, weight="Regular", flag=None):
        return {
            **layer(name, "1", x, y, width, height), "66": [javascript(source)],
            "f": palette[color] + "-100", "1": "System " + weight, **visible_when(flag),
        }

    def label(value):
        return f"sendToWidgy({json.dumps(value, ensure_ascii=False)});"

    def schedule_field(expression):
        variable = "$" + "{widgy.schedule}"
        return (
            f'try{{const s=JSON.parse(decodeURIComponent("{variable}"));'
            f'sendToWidgy(({expression})||"");}}catch{{sendToWidgy("");}}'
        )

    def badge(name, source, x, y, width, color, fill, flag, border=None):
        result = [text_layer(name, source, x + 17, y + 4, width - 32, 38, color, "Semibold")]
        if border:
            result.extend([
                rectangle(name + " · фон", x + 3, y + 3, width - 6, 43, fill, 41, flag),
                rectangle(name + " · рамка", x, y, width, 49, border, 41, flag),
            ])
        else:
            result.append(rectangle(name + " · фон", x, y, width, 49, fill, 41, flag))
        return result

    # Widgy stores the frontmost layer first on a 1600 × 1600 grid.
    logo = {
        **layer("Логотип МГПУ", "5", 64, 34, 157, 145),
        "1": "Javascript [Async + No main()]", "22": label(SITE + "logo.png"),
    }
    profile_width = min(1170, max(240, len(profile) * 28 + 66))
    layers = [
        logo,
        text_layer("МГПУ • ИИЯ", label("МГПУ • ИИЯ"), 260, 34, 1272, 78, "ink", "Heavy"),
        text_layer("Профиль", label(profile), 287, 119, profile_width - 50, 54, "red", "Bold"),
        rectangle("Профиль · фон", 263, 115, profile_width - 6, 63, "red_light", 40),
        rectangle("Профиль · рамка", 260, 112, profile_width, 69, "red_border", 40),
        rectangle("Красная линия шапки", 0, 211, 1600, 8, "red"),
        rectangle("Шапка", 0, 0, 1600, 211, "card"),
        rectangle("Тень шапки", 0, 219, 1600, 7, "shadow"),
    ]

    for day, title in enumerate(("Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс")):
        x = 64 + 213 * day
        flag = f"d{day}"
        date = schedule_field(f"s.days[{day}]")
        layers.extend([
            text_layer(title, label(title), x + 61, 261, 120, 45, "white", "Bold", flag),
            text_layer(title + " · дата", date, x + 38, 308, 123, 43, "white", "Bold", flag),
            rectangle(title + " · сегодня", x, 248, 194, 118, "red", 37, flag),
            text_layer(title, label(title), x + 61, 261, 120, 45, "secondary", "Bold"),
            text_layer(title + " · дата", date, x + 38, 308, 123, 43, "ink", "Bold"),
            rectangle(title + " · фон", x + 3, 251, 188, 112, "card", 37),
            rectangle(title + " · рамка", x, 248, 194, 118, "border", 37),
        ])

    for i in range(4):
        y = 399 + 287 * i
        row = lambda field: schedule_field(f"s.rows[{i}]?.{field}")
        layers.extend([
            text_layer("Номер и время пары", row("time"), 129, y + 22, 680, 51, "red", "Bold"),
            text_layer("Предмет", row("subject"), 129, y + 73, 1358, 78, "ink", "Semibold"),
            text_layer("Группа" if kind == "teacher" else "Преподаватель", row("details"),
                       129, y + 151, 1358, 47, "red" if kind == "teacher" else "secondary",
                       "Bold" if kind == "teacher" else "Regular"),
            text_layer("Аудитория", row("room"), 129, y + 199, 1358, 46, "ink", "Semibold"),
        ])
        layers.extend(badge("Вид занятия", row("type"), 1190, y + 23, 292, "red", "red_light", f"t{i}"))
        layers.extend(badge("Подгруппа", row("subgroup"), 893, y + 23, 277, "orange",
                            "orange_light", f"g{i}", "border"))
        layers.extend(badge("Замена", row("substitute"), 713, y + 23, 162, "orange",
                            "orange_light", f"s{i}", "orange_border"))
        layers.extend([
            rectangle("Параллельная пара · фон", 80, y, 1456, 264, "orange_light", 17, f"p{i}"),
            rectangle("Параллельная пара · полоса", 64, y, 1472, 264, "orange", 17, f"p{i}"),
            rectangle("Пара · фон", 80, y, 1456, 264, "card", 17, f"r{i}"),
            rectangle("Пара · полоса", 64, y, 1472, 264, "red", 17, f"r{i}"),
            rectangle("Пара · тень", 64, y + 6, 1472, 264, "shadow", 17, f"r{i}"),
        ])

    layers.extend([
        text_layer("Статус расписания", schedule_field("s.rows.length?null:s.status"),
                   82, 451, 1436, 71, "secondary"),
        text_layer("Дополнительные занятия", schedule_field("s.rows.length?s.status:null"),
                   80, 1529, 1440, 52, "red", "Bold"),
        rectangle("Фон", 0, 0, 1600, 1600, "background"),
    ])
    for ident, item in enumerate(reversed(layers), start=1):
        item["d0"] = ident

    source = (ROOT / "widgy-schedule.js").read_text(encoding="utf-8")
    target = json.dumps({"type": kind, "name": profile}, ensure_ascii=False)
    source = re.sub(r"^const target = .*;$", lambda _: f"const target = {target};", source, flags=re.M)
    return {
        "0": 27, "1": layers, "3": f"МГПУ · {profile}", "5": "Расписание МГПУ",
        "6": 0, "a2": len(layers) + 1, "20": False, "21": False, "29": True,
        "android": 1, "2": [
            f"{palette[key]}-" + "".join(value + ("FF" if len(value) == 6 else "") for value in colors)
            for key, colors in COLORS.items()
        ],
        "36": [
            {
                "0": VARIABLE_ID, "1": "schedule", "2": 0,
                "3": {
                    **layer("Variable: schedule", "1", 0, 0, 800, 200),
                    "d0": -1, "66": [javascript(source)]
                }
            }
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
