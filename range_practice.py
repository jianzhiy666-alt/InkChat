"""Deterministic, local Python range practice variants.

No user or model code is executed. Parameters are small integers, and Python's
built-in range provides the only computation.
"""
from __future__ import annotations

import random
from typing import Any

MIN_ENDPOINT = -20
MAX_ENDPOINT = 20
MAX_STEP = 10
MAX_DISPLAY = 12
KINDS = ("last", "count", "sequence")


def _values(start: int, stop: int, step: int) -> list[int]:
    return list(range(start, stop, step))


def _preview(values: list[int]) -> str:
    shown = " ".join(str(x) for x in values[:MAX_DISPLAY])
    if len(values) > MAX_DISPLAY:
        shown += " …"
    return shown


def _validate(start: int, stop: int, step: int) -> None:
    if not (MIN_ENDPOINT <= start <= MAX_ENDPOINT):
        raise ValueError(f"起点必须在 {MIN_ENDPOINT} 到 {MAX_ENDPOINT} 之间")
    if not (MIN_ENDPOINT <= stop <= MAX_ENDPOINT):
        raise ValueError(f"终点必须在 {MIN_ENDPOINT} 到 {MAX_ENDPOINT} 之间")
    if step == 0:
        raise ValueError("步长不能为 0")
    if not (-MAX_STEP <= step <= MAX_STEP):
        raise ValueError(f"步长必须在 -{MAX_STEP} 到 {MAX_STEP} 之间")


def make_variant(start: int, stop: int, step: int, kind: str) -> dict[str, Any]:
    _validate(start, stop, step)
    if kind not in KINDS:
        raise ValueError("题型必须是 last、count 或 sequence")
    values = _values(start, stop, step)
    count = len(values)
    if kind == "sequence" and count > MAX_DISPLAY:
        raise ValueError(f"完整序列超过 {MAX_DISPLAY} 项，请调整参数")
    seq_text = _preview(values)
    head = f"range({start}, {stop}, {step})"
    if kind == "last":
        question = f"{head} 最后输出什么？"
        if count:
            answer = str(values[-1])
            derivation = f"{head} 依次生成 {count} 个整数：{seq_text}；最后一个是 {values[-1]}。"
        else:
            answer = "没有输出（空序列）"
            derivation = f"{head} 不产生任何整数，是空序列，所以没有输出。"
    elif kind == "count":
        question = f"{head} 循环执行多少次？"
        answer = str(count)
        derivation = f"{head} 共有 {count} 个整数，所以循环 {count} 次。"
    else:
        question = f"{head} 的完整整数序列是什么？"
        answer = seq_text if count else "空序列，没有输出"
        derivation = f"{head} 按步长 {step} 生成，共 {count} 项，顺序是 {answer}。"
    return {
        "key": f"{kind}:{start}:{stop}:{step}",
        "kind": kind,
        "start": start,
        "stop": stop,
        "step": step,
        "question": question,
        "answer": answer,
        "derivation": derivation,
        "sequence": values,
        "display": seq_text,
        "count": count,
        "empty": count == 0,
    }


def generate_variant(seed: int = 0, exclude: str | None = None, kind: str = "auto") -> dict[str, Any]:
    if kind not in ("auto",) + KINDS:
        raise ValueError("题型必须是 auto、last、count 或 sequence")
    rng = random.Random(int(seed))
    for _ in range(300):
        start = rng.randint(-9, 9)
        stop = rng.randint(-9, 9)
        step = rng.choice([-4, -3, -2, -1, 1, 2, 3, 4])
        chosen = rng.choice(KINDS) if kind == "auto" else kind
        key = f"{chosen}:{start}:{stop}:{step}"
        if key == exclude:
            continue
        try:
            variant = make_variant(start, stop, step, chosen)
        except ValueError:
            continue
        if variant["key"] == exclude:
            continue
        variant["seed"] = int(seed)
        return variant
    # Bounded fallback: always valid, never the excluded key, no model involved.
    for chosen, (start, stop, step) in [
        ("last", (1, 6, 1)), ("count", (2, 12, 2)), ("sequence", (4, -1, -1)),
    ]:
        if kind not in ("auto", chosen):
            continue
        key = f"{chosen}:{start}:{stop}:{step}"
        if key != exclude:
            variant = make_variant(start, stop, step, chosen)
            variant["seed"] = int(seed)
            return variant
    raise ValueError("无法生成不同题目，请更换 seed")
