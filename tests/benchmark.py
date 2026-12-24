"""Manual local performance check using throwaway Markdown files."""

import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.storage import Library


def timed(fn):
    start = time.perf_counter()
    fn()
    return round((time.perf_counter() - start) * 1000)


def run(count):
    with TemporaryDirectory() as folder:
        lib = Library(Path(folder))
        for idx in range(count):
            text = (
                f"# 控制系统 {idx}\n\n[[控制系统 {idx // 2}]]\n\n"
                + "在 PWM 电路里，LED 和 MOSFET 的作用不同。用 STM32 读取 ADC。\n" * 25
            )
            (lib.root / f"控制系统 {idx}.md").write_text(text, encoding="utf8")
        print(
            count,
            {
                "first_map_ms": timed(lib.graph),
                "warm_map_ms": timed(lib.graph),
                "search_ms": timed(lambda: lib.scan("电路")),
                "warm_search_ms": timed(lambda: lib.scan("adc")),
            },
            flush=True,
        )


if __name__ == "__main__":
    for count in (25, 250, 1000):
        run(count)
