"""Build the Windows icon from the same SVG as the app sidebar."""
import subprocess
from pathlib import Path

if __name__ == "__main__":
    subprocess.run(["node", "build_icon.mjs"], cwd=Path(__file__).parent, check=True)
