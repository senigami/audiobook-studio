"""The handbook's jQuery tag is blocked by the browser if its hash is wrong,
and the page then never loads."""
from pathlib import Path

HANDBOOK = Path(__file__).resolve().parent.parent / "docs" / "handbook" / "index.html"
# openssl dgst -sha384 of code.jquery.com/jquery-3.7.1.min.js
JQUERY_371 = "sha384-1H217gwSVyLSIfaLxHbE7dRb3v4mYCKbpQvzx0cegeju1MVsGrX5xXxAvs/HgeFs"


def test_handbook_pins_the_real_jquery_hash():
    tag = next(line for line in HANDBOOK.read_text(encoding="utf-8").splitlines() if "jquery-3.7.1.min.js" in line)
    assert f'integrity="{JQUERY_371}"' in tag
