"""The Studio version that plugins' ``min_studio`` is compared against.

One constant, kept equal to ``pyproject.toml`` by a test, so the loader never
has to read packaging metadata (absent in a source checkout).
"""

STUDIO_VERSION = "2.0.0"
