"""Export the published timetable and exam session as calendars for Widgy."""

import argparse
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unicodedata
from zipfile import ZIP_DEFLATED, ZipFile


DAYS = {
    day: index
    for index, day in enumerate(
        ("ПОНЕДЕЛЬНИК", "ВТОРНИК", "СРЕДА", "ЧЕТВЕРГ", "ПЯТНИЦА", "СУББОТА", "ВОСКРЕСЕНЬЕ")
    )
}
SUBSTITUTE = re.compile(r"\s*\((?:замена|зам\.?)\)", re.IGNORECASE)
INITIALS = re.compile(r"([А-ЯЁа-яё-]+)\s+([А-ЯЁ])\.\s*(?:([А-ЯЁ])\.)?")
TIME = re.compile(r"(\d{1,2})[.:](\d{2})(?:\s*[-–—]\s*(\d{1,2})[.:](\d{2}))?")
MOSCOW = timezone(timedelta(hours=3))


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def escape_ical(value):
    return (
        value.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\n", "\\n")
    )


def fold_ical(line):
    """Fold at 75 UTF-8 bytes without splitting a multibyte character."""
    data = line.encode()
    chunks = []
    while len(data) > 75:
        end = 75
        while data[end] & 0xC0 == 0x80:
            end -= 1
        chunks.append(data[:end])
        data = b" " + data[end:]
    chunks.append(data)
    return b"\r\n".join(chunks)


def lesson_date(item, weeks):
    if "date" in item:
        return date.fromisoformat(item["date"])
    week = weeks.get(str(item["week"]))
    if isinstance(week, dict) and week.get("start"):
        start = date.fromisoformat(week["start"])
    else:
        date_range = week if isinstance(week, str) else item["date_range"]
        first_date = date_range.split()[0]
        start = datetime.strptime(first_date, "%d.%m.%Y" if len(first_date) == 10 else "%d.%m.%y").date()
    return start + timedelta(days=DAYS[item["day"]])


def format_utc(value):
    return value.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def event_times(item, weeks):
    day = lesson_date(item, weeks)
    match = TIME.fullmatch(item["time"].strip())
    if not match:
        raise ValueError(f"Неизвестный формат времени: {item['time']!r} ({day})")
    hour, minute, end_hour, end_minute = match.groups()
    start = datetime(day.year, day.month, day.day, int(hour), int(minute), tzinfo=MOSCOW)
    end = start.replace(hour=int(end_hour), minute=int(end_minute)) if end_hour else None
    if end is not None and end < start:
        end += timedelta(days=1)
    return format_utc(start), format_utc(end) if end else None


def write_calendar(name, kind, entries, weeks, stamp):
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//MCU Schedule//Widgy calendar//RU",
        "CALSCALE:GREGORIAN",
        f"X-WR-CALNAME:{escape_ical('МГПУ · ' + name)}",
        "X-WR-TIMEZONE:Europe/Moscow",
    ]
    occurrences = Counter()
    for item in entries:
        start, end = event_times(item, weeks)
        room = item.get("room") or ""
        subject = item.get("subject") or "Занятие"
        event_type = item.get("type") or ""
        description = [
            f"{label}: {item[field]}"
            for label, field in (
                ("Тип занятия", "type"),
                ("Группа", "group"),
                ("Преподаватель", "teacher"),
                ("Подгруппа", "subgroup"),
                ("Консультация", "consultation"),
            )
            if item.get(field)
        ]
        if item.get("is_substitute"):
            description.append("Замена")

        identity = (kind, name, start, subject, event_type, item.get("group"), item.get("subgroup"))
        digest = sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()[:24]
        occurrences[digest] += 1
        lines += [
            "BEGIN:VEVENT",
            f"UID:{digest}-{occurrences[digest]}@mcu-schedule.ru",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{start}",
        ]
        if end and end != start:
            lines.append(f"DTEND:{end}")
        if event_type in ("Экзамен", "Зачёт", "Консультация"):
            subject = f"{event_type} · {subject}"
        if room:
            subject = f"{subject} · {room}"
            lines.append(f"LOCATION:{escape_ical(room)}")
        lines += [
            f"SUMMARY:{escape_ical(subject)}",
            "DESCRIPTION:" + escape_ical("\n".join(description)),
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return b"\r\n".join(map(fold_ical, lines)) + b"\r\n"


def teacher_calendars(teachers, session):
    entries = {}
    for raw_name, lessons in teachers.items():
        name = SUBSTITUTE.sub("", raw_name).strip()
        if name != raw_name.strip():
            lessons = [{**item, "is_substitute": True} for item in lessons]
        entries.setdefault(name, []).extend(lessons)

    for name, lessons in entries.items():
        match = INITIALS.search(name)
        if not match:
            continue
        surname, first, middle = match.groups()
        middle = middle or "[А-ЯЁ]"
        full_name = re.compile(
            rf"(?:^|\s){re.escape(surname)}\s+(?:{first}[а-яё-]+\s+{middle}[а-яё-]+"
            rf"|{first}\.\s*{middle}\.)",
            re.IGNORECASE,
        )
        lessons.extend(
            {**item, "group": group}
            for group, exams in session.items()
            for item in exams
            if full_name.search(item["teacher"])
        )
    return entries


def export_calendars(source, output):
    schedule = read_json(source / "schedule.json")
    session_file = source / "session.json"
    session = read_json(session_file)["groups"] if session_file.exists() else {}
    groups = {name: lessons + session.get(name, []) for name, lessons in schedule["groups"].items()}
    groups.update({name: exams for name, exams in session.items() if name not in groups})
    teachers = teacher_calendars(schedule["teachers"], session)
    stamp = format_utc(datetime.now(timezone.utc))
    paths = set()
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as temp_dir:
        temp_zip = Path(temp_dir) / output.name
        with ZipFile(temp_zip, "w", compression=ZIP_DEFLATED) as archive:
            for folder, schedules in (("Группы", groups), ("Преподаватели", teachers)):
                for name, entries in schedules.items():
                    filename = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
                    path = f"{folder}/{filename}.ics"
                    filesystem_key = unicodedata.normalize("NFC", path).casefold()
                    if filesystem_key in paths:
                        suffix = sha256(name.encode()).hexdigest()[:8]
                        path = f"{folder}/{filename}-{suffix}.ics"
                        filesystem_key = unicodedata.normalize("NFC", path).casefold()
                    paths.add(filesystem_key)
                    archive.writestr(path, write_calendar(name, folder, entries, schedule["weeks"], stamp))
        temp_zip.replace(output)
    return len(groups), len(teachers)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).parent)
    parser.add_argument("--output", type=Path, default=Path("dist/mgpu-widgy-calendars.zip"))
    args = parser.parse_args()
    groups, teachers = export_calendars(args.source, args.output)
    print(f"{args.output}: {groups} групп, {teachers} календарей преподавателей")
