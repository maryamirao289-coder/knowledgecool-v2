"""JSON-lines bridge for headless UI tests. Never uses the user's settings."""

import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.service import Desktop
from core.storage import Library, write_json

NOTES = [
    (
        "控制/PWM.md",
        "控制",
        "PWM 脉宽调制",
        "高电平在一个周期里占多长时间？见 [[占空比#计算示例|计算占空比]]。也可以用 [定时器](../嵌入式/定时器.md) 驱动 LED。\n\n## 工作原理\n\n周期为 $T$，高电平时间为 $t_{on}$。\n\n$$D=\\frac{t_{on}}{T}\\times 100\\%$$\n\n## 调光\n\n使用 [[LED 调光]]。",
    ),
    (
        "控制/占空比.md",
        "控制",
        "占空比",
        "一个周期中高电平持续的时间与总周期的比值。\n\n## 计算示例\n\n高电平为 0.3 ms，周期为 1 ms，占空比为 30%。\n\n## 示例代码\n\n\x60\x60\x60c\nint duty = 30;\n\x60\x60\x60",
    ),
    ("控制/闭环控制.md", "控制", "闭环控制", "用 [[PID]] 调整 [[PWM]]。"),
    ("控制/PID.md", "", "PID", "由比例、积分和微分三项组成。 [[闭环控制]]"),
    (
        "控制/电机调速.md",
        "控制",
        "电机调速",
        "设定 PWM，使用 [[闭环控制]] 和 [[定时器]]。",
    ),
    ("电路/LED 调光.md", "照明", "LED 调光", "[[PWM]] 和 [[恒流源]] 两种思路。"),
    ("电路/恒流源.md", "照明", "恒流源", "MOSFET 工作区间。"),
    ("电路/Buck.md", "电源", "Buck", "与 [[LDO]] 比较。驱动 MOSFET 使用 PWM。"),
    ("电路/LDO.md", "电源", "LDO", "压差损耗。"),
    ("电路/开关电源.md", "电源", "开关电源", "[[Buck]]"),
    ("嵌入式/定时器.md", "单片机", "定时器", "STM32 定时器输出 [[PWM]]。"),
    ("嵌入式/中断优先级.md", "单片机", "中断优先级", "STM32 中断。"),
    ("嵌入式/串口.md", "单片机", "串口", "使用 [[中断优先级]]，[[未整理]]"),
    ("其他.txt", "", "随手记", "备用笔记"),
]


def seed(desktop, root, extra=0):
    root.mkdir(parents=True, exist_ok=True)
    for path, tags, title, text in NOTES:
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f"# {title}\n\n{text}\n", encoding="utf-8")
        if tags:
            desktop.change("tags", [path], tags)
    desktop.change("link", ["电路/Buck.md", "控制/闭环控制.md"], "")
    for idx in range(extra):
        (root / f"测试 {idx}.md").write_text(
            f"# 样本 {idx}\n\n[[控制/PWM]] [[电路/Buck]]", encoding="utf-8"
        )


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    with (
        TemporaryDirectory() as tmp,
        patch("core.storage.send_to_recycle_bin", side_effect=lambda p: p.unlink()),
    ):
        data = Path(tmp)
        root = data / "library"
        write_json(data / "config.json", {"output_dir": str(root)})
        desktop = Desktop(
            data,
            lambda: data,
            choose_archive=lambda *_: data / "library.zip",
            choose_report=lambda *_: data / "report.csv",
        )
        address = ""
        safe = {
            "config",
            "configure",
            "documents",
            "cancel_search",
            "suggest",
            "read",
            "page",
            "excerpt",
            "change",
            "graph",
            "graph_views",
            "review",
            "backup",
            "install_example",
            "reference",
            "note",
            "save_note",
            "pins",
            "chat_archive",
            "archived_chats",
            "pin",
            "wallpaper",
            "export",
            "statistics",
            "export_usage",
            "warnings",
            "progress",
        }
        for line in sys.stdin:
            name, args = json.loads(line)
            try:
                if name == "seed":
                    result = seed(desktop, root, *args)
                elif name == "report_rows":
                    import csv

                    with (data / "report.csv").open(
                        encoding="utf-8-sig", newline=""
                    ) as report:
                        result = list(csv.DictReader(report))
                elif name == "test_endpoint":
                    port = int(args[0])
                    if not 1 <= port <= 65535:
                        raise ValueError("Invalid port")
                    address = f"http://127.0.0.1:{port}/v1"
                    desktop._cfg["api_profiles"] = {
                        "模拟接口": {
                            "model": "demo",
                            "base_url": address,
                            "stream": True,
                            "stream_usage": True,
                            "api_key": "",
                        }
                    }
                    desktop._cfg["selected_api_profile"] = "模拟接口"
                    result = None
                elif name == "models" and address:
                    if args[2] != address or args[3] not in (
                        "",
                        None,
                        "synthetic-test",
                    ):
                        raise ValueError("Only the test server is allowed")
                    result = desktop.models(*args)
                elif name == "ask" and address:
                    profile = desktop._cfg["api_profiles"][args[1]]
                    if profile["base_url"] != address or profile["api_key"]:
                        raise ValueError("Only the test server is allowed")
                    result = desktop.ask(*args)
                elif name == "empty":
                    sample = data / "demo"
                    desktop._library = Library(sample)
                    desktop._cfg["output_dir"] = str(sample)
                    result = None
                elif name == "external":
                    desktop._library.resolve(args[0]).write_text(
                        args[1], encoding="utf-8"
                    )
                    result = None
                elif name in safe:
                    result = getattr(desktop, name)(*args)
                else:
                    raise ValueError(f"Unexpected test bridge call: {name}")
                reply = {"result": result}
            except (
                OSError,
                ValueError,
                TypeError,
                KeyError,
                RuntimeError,
                IndexError,
            ) as exc:
                reply = {"error": str(exc)}
            print(json.dumps(reply, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
