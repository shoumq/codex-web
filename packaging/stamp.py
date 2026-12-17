"""Use the workflow counter, which stays constant when a failed run is retried."""
import os
from pathlib import Path

number = int(os.environ["GITHUB_RUN_NUMBER"]) + 2
minor, patch = divmod(number, 65536)
if minor > 254:
    raise ValueError("Start a new major release")
version = f"2.{minor + 1}.{patch}"
Path(__file__).resolve().parents[1].joinpath("studio_version.txt").write_text(version + "\n", encoding="ascii")
print("Building GPT Studio", version)
