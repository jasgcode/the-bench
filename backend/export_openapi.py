"""Export the FastAPI app's OpenAPI schema to ``openapi.json``.

Run with: ``uv run python export_openapi.py``
"""

import json
from pathlib import Path

from main import app


def main() -> None:
    schema = app.openapi()
    output = Path(__file__).parent / "openapi.json"
    output.write_text(json.dumps(schema, indent=2) + "\n")
    print(f"Wrote {output}")


if __name__ == "__main__":
    main()
