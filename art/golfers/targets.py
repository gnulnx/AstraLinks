"""Fetch only the CC0 mesh and shape data used by the Blender build."""

from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import sys
import urllib.request

REV = "30c159e4632ce72a6c0c6ec9650987cf432608cc"
URL = "https://raw.githubusercontent.com/makehumancommunity/mpfb2/" + REV + "/src/mpfb/data/"
TARGETS = [
    *(
        f"macrodetails/{shape}-{sex}-young"
        for sex in ("male", "female")
        for shape in ("asian", "african", "caucasian")
    ),
    *(f"macrodetails/universal-{sex}-young-maxmuscle-averageweight" for sex in ("male", "female")),
    "mouth/mouth-angles-up",
    "mouth/mouth-scale-horiz-incr",
    "mouth/mouth-upperlip-volume-incr",
    "mouth/mouth-lowerlip-volume-incr",
    "head/head-square",
    "head/head-diamond",
    "chin/chin-width-incr",
    *(
        f"{area}/{side}-{prop}"
        for side in ("l", "r")
        for area, prop in (
            ("cheek", "cheek-bones-incr"),
            ("eyes", "eye-scale-incr"),
            ("eyes", "eye-corner2-up"),
        )
    ),
]


def fetch(dest):
    def download(path):
        output = dest / path.split("/")[-1]
        if not output.is_file():
            with urllib.request.urlopen(URL + path, timeout=30) as resource:
                output.write_bytes(resource.read())

    dest.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, ["3dobjs/base.obj"] + [f"targets/{k}.target.gz" for k in TARGETS]))


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
