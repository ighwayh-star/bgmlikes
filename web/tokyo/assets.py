"""Prepare the self-hosted MapLibre runtime, including redistribution notices."""
from pathlib import Path
from shutil import copyfile

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1] / "data" / "tokyo"


def prepare_assets(output):
    modules = BASE / "node_modules"
    output.mkdir(exist_ok=True, parents=True)
    copyfile(modules / "maplibre-gl/dist/maplibre-gl.css", output / "maplibre-gl.css")
    for name, notice in (
        ("maplibre-gl", modules / "maplibre-gl/LICENSE.txt"),
        ("pmtiles", HERE / "PMTiles-LICENSE.txt"),
    ):
        script = (modules / name / "dist" / (name + ".js")).read_bytes()
        license_text = notice.read_bytes().replace(b"*/", b"* /")
        (output / (name + ".js")).write_bytes(b"/*!\n" + license_text + b"\n*/\n" + script)


if __name__ == "__main__":
    prepare_assets(BASE / "japan")
