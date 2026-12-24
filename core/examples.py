"""The sample library is only installed by explicit user action."""

from pathlib import Path
from tempfile import TemporaryDirectory

FOLDER = "电子入门"
START = "从这里开始.md"
NOTES = (
    START,
    "信号/PWM.md",
    "信号/占空比.md",
    "信号/周期与频率.md",
    "实现/LED 调光.md",
    "实现/定时计数.md",
    "控制/亮度反馈.md",
    "控制/PI 调节.md",
)
SOURCE = Path(__file__).resolve().parents[1] / "examples" / FOLDER
CONFLICT = "已存在「电子入门」文件夹或同名文件，未写入任何示例。"


def install(root):
    """Publish a complete, standalone set. Never merge with an existing folder."""
    target = root / FOLDER
    if target.exists() or target.is_symlink():
        raise ValueError(CONFLICT)
    root.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=root, prefix=".kc-demo-") as temp:
        stage = Path(temp) / FOLDER
        for name in NOTES:
            note = stage / name
            note.parent.mkdir(exist_ok=True, parents=True)
            note.write_bytes((SOURCE / name).read_bytes())
        if target.exists() or target.is_symlink():
            raise ValueError(CONFLICT)
        stage.rename(target)
    return f"{FOLDER}/{START}"
