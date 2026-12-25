from dataclasses import dataclass


@dataclass(frozen=True)
class Player:
    name: str
    female: bool
    shape: tuple
    skin: str
    lips: str
    hair: str
    highlight: str
    eyes: str
    polo: str
    pants: str
    detail: str


PLAYERS = [
    Player(
        "grant",
        False,
        (0.84, 0.06, 0.10),
        "e29c78",
        "ad6656",
        "522f26",
        "9a5b3b",
        "6ca3a3",
        "e74929",
        "182e44",
        "fff5dd",
    ),
    Player(
        "maya",
        True,
        (0.18, 0.72, 0.10),
        "975943",
        "ad4c53",
        "24131a",
        "583128",
        "aa612d",
        "d82950",
        "fff6eb",
        "ffb247",
    ),
    Player(
        "kai",
        False,
        (0.28, 0.12, 0.60),
        "cf855e",
        "ae6457",
        "171721",
        "493633",
        "955332",
        "142944",
        "d4c29e",
        "f8a227",
    ),
    Player(
        "liv",
        True,
        (0.89, 0.03, 0.08),
        "f3a988",
        "c75c61",
        "844422",
        "e2a858",
        "50868a",
        "168c8b",
        "102e42",
        "f9ffff",
    ),
]
