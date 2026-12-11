"""Converte as exportações XLSX do MEC em dados para o catálogo do Mentary."""

import json
import re
import sys
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import xml.etree.ElementTree as ET

SOURCES = (
    ("EF", "3e823abb2af70d76c6206f1743671315311ec2ef7a472054f67a64400a6ad5ea"),
    ("EM", "f89493a6dcc8315a1803e0cbaa5966e582e13733798175fd3c5485c0c0dd4127"),
)
EM_COMPONENTS = {
    "LGG": "Linguagens e suas Tecnologias",
    "MAT": "Matemática e suas Tecnologias",
    "CNT": "Ciências da Natureza e suas Tecnologias",
    "CHS": "Ciências Humanas e Sociais Aplicadas",
    "LP": "Língua Portuguesa",
}


def text(node):
    return "".join(value.text or "" for value in node.findall(".//{*}t"))


def extract(path, stage, checksum):
    if sha256(Path(path).read_bytes()).hexdigest() != checksum:
        raise ValueError(f"Hash inesperado para {path}")
    with ZipFile(path) as workbook:
        strings = [text(item) for item in ET.fromstring(workbook.read("xl/sharedStrings.xml"))]
        sheets = ET.fromstring(workbook.read("xl/workbook.xml")).findall(".//{*}sheet")
        for index, sheet in enumerate(sheets, 1):
            name = sheet.get("name").strip()
            if stage == "EF" and ("Comentad" in name or name.startswith("Comp")):
                continue
            if stage == "EM" and not name.startswith("Hab."):
                continue
            xml = ET.fromstring(workbook.read(f"xl/worksheets/sheet{index}.xml"))
            for row in xml.findall(".//{*}sheetData/{*}row"):
                cells = {}
                for cell in row:
                    value = cell.findtext("{*}v") or ""
                    cell_type = cell.get("t")
                    column = cell.get("r").rstrip("0123456789")
                    cells[column] = strings[int(value)] if cell_type == "s" else text(cell) if cell_type == "inlineStr" else value
                if stage == "EF":
                    value = cells.get("F" if name in ("Língua Portuguesa", "Língua Inglesa") else "E", "")
                    skill = re.match(r"^\s*\((EF\d{2}[A-Z]{2}\d{2})\)\s*(.+)", value, re.S)
                    if not skill:
                        continue
                    code, description = skill.groups()
                    years, component = cells["B"], name
                else:
                    code = cells.get("B", "").strip()
                    skill = re.fullmatch(r"EM\d{2}(?:(LGG|MAT|CNT|CHS)\d{3}|(LP)\d{2})", code)
                    if not skill:
                        continue
                    description, years = cells.get("C", ""), cells["A"]
                    component = EM_COMPONENTS[skill[1] or skill[2]]
                if not description.strip():
                    raise ValueError(f"Descrição ausente: {code}")
                yield {"code": code, "description": description.strip(), "stage": stage, "years": years.strip(),
                       "component": component, "sheet": name, "row": int(row.get("r"))}


if __name__ == "__main__":
    fundamental, medio, output = sys.argv[1:]
    catalog = {}
    for source, path in zip(SOURCES, (fundamental, medio)):
        for item in extract(path, *source):
            if item["code"] in catalog:
                raise ValueError(f"Código duplicado: {item['code']}")
            catalog[item["code"]] = item
    Path(output).write_text(
        "[\n" + ",\n".join(json.dumps(catalog[code], ensure_ascii=False) for code in sorted(catalog)) + "\n]\n",
        encoding="utf-8",
    )
    print(f"{len(catalog)} habilidades")
