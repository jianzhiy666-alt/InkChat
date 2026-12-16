"""本地课件原文检索：无网络、无密钥、不保存。

职责
----
* ``related(query, slides)``：给定查询与课件页，返回至多两页最相关的原文片段。
* ``retrieve`` 只做纯内存计算，输入来自调用方，输出不包含分数。

边界
----
* ``slides`` 最多 300 页，每页 ``n`` 为正整数，``text`` 不超过 2000 字。
* ``query`` 去掉首尾空白后必须为 1..2600 字。
* 只返回命中页中的原文连续子串，长度不超过 200 字。
* 仅由空白、标点、常见虚词组成的查询视为无依据，返回空列表。
* 不做任何网络请求，不写磁盘，不缓存跨请求数据。
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Sequence

from sklearn.feature_extraction.text import TfidfVectorizer

MAX_SLIDES = 300
MAX_PAGE_CHARS = 2000
MAX_QUERY_CHARS = 2600
MAX_HITS = 2
MAX_EXCERPT = 200
MATERIAL_BUDGET = 16000
CHUNK_SIZE = 180
CHUNK_OVERLAP = 60

# 约 180 字带重叠切块：保证长页末尾也能被检索到。
def _chunks(text: str) -> list[tuple[int, str]]:
    """把一页原文切成 (起始下标, 文本) 的块，重叠覆盖结尾。"""
    if not text:
        return []
    step = CHUNK_SIZE - CHUNK_OVERLAP
    out: list[tuple[int, str]] = []
    start = 0
    while start < len(text):
        piece = text[start:start + CHUNK_SIZE]
        if piece.strip():
            out.append((start, piece))
        if start + CHUNK_SIZE >= len(text):
            break
        start += step
    return out


_ASCII_WORD = re.compile(r"[A-Za-z0-9_]+")
_CJK = re.compile(r"[\u4e00-\u9fff]")
_STOP_WORDS = {"的", "了", "和", "是", "在", "我", "你", "他", "它", "们", "把", "被", "就", "也", "都", "而", "与", "及", "或", "这", "那", "一个", "什么", "怎么", "如何", "一下", "请问", "the", "a", "an", "is", "are", "of", "to", "and", "or", "in", "on", "it", "this", "that"}


def _meaningful(query: str) -> bool:
    """查询是否包含可用于检索的实义内容。"""
    words = [w.lower() for w in _ASCII_WORD.findall(query)]
    if any(w not in _STOP_WORDS and not w.isdigit() for w in words):
        return True
    cjk = [c for c in query if _CJK.match(c)]
    if any(c not in _STOP_WORDS for c in cjk):
        return True
    # 纯符号、纯空白或只含虚词/单个数字
    return False


def _norm(text: str) -> str:
    """统一空白，便于匹配代码片段与英文词。"""
    return re.sub(r"\s+", " ", text).strip()


@dataclass
class _Hit:
    n: int
    score: float
    chunk_text: str
    order: int


def _excerpt(text: str, query: str) -> str:
    """命中块本身长度已不超过 200，直接返回原始连续子串。"""
    return text


_PAGE_QUERY = re.compile(
    r"(?:第\s*(\d+)\s*页|(?<![A-Za-z])(?:slide|page|p)\s*\.?\s*(\d+)\b)",
    re.IGNORECASE,
)


def page_number(query: str) -> int | None:
    """Extract an explicit slide/page number, or None for keyword queries."""
    if not isinstance(query, str):
        return None
    match = _PAGE_QUERY.search(query)
    if not match:
        return None
    raw = match.group(1) or match.group(2)
    try:
        n = int(raw)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def lookup_pages(query: str, slides: Sequence[dict], total: int = 0,
                 blank: Sequence[int] | None = None) -> dict:
    """Route explicit page questions before keyword retrieval.

    Returns ``{"hits": [...], "status": ..., "page": n|None, "total": int}``.
    Statuses: page_hit, page_blank, page_out_of_range, page_beyond_candidates,
    keyword_hit, no_match, no_slides. The HTTP layer adds ``{"hits": ...}``
    compatibility while the UI can distinguish each fallback precisely.
    """
    if not isinstance(query, str):
        return {"hits": [], "status": "no_match", "page": None, "total": int(total or 0)}
    query = query.strip()
    if not (1 <= len(query) <= MAX_QUERY_CHARS):
        return {"hits": [], "status": "no_match", "page": None, "total": int(total or 0)}

    page_map = _slide_map(slides)
    total_n = max(0, int(total or 0))
    if total_n == 0 and page_map:
        total_n = max(page_map)
    blank_set: set[int] = set()
    for value in list(blank or [])[:MAX_SLIDES]:
        if isinstance(value, int) and not isinstance(value, bool) and value > 0:
            blank_set.add(value)

    explicit = page_number(query)
    if explicit is not None:
        if total_n and explicit > total_n:
            return {"hits": [], "status": "page_out_of_range", "page": explicit, "total": total_n}
        if explicit in blank_set:
            return {"hits": [], "status": "page_blank", "page": explicit, "total": total_n}
        text = page_map.get(explicit)
        if text is not None:
            body = text.strip()
            if not body:
                return {"hits": [], "status": "page_blank", "page": explicit, "total": total_n}
            # The excerpt must be an exact contiguous substring of that page.
            excerpt = body[:MAX_EXCERPT]
            return {"hits": [{"n": explicit, "excerpt": excerpt}], "status": "page_hit",
                    "page": explicit, "total": total_n}
        # Inside the deck but outside the 300-page candidate window/metadata.
        return {"hits": [], "status": "page_beyond_candidates", "page": explicit,
                "total": total_n}

    if not page_map:
        return {"hits": [], "status": "no_slides", "page": None, "total": total_n}
    hits = related(query, slides)
    return {"hits": hits, "status": "keyword_hit" if hits else "no_match",
            "page": None, "total": total_n}


def related(query: str, slides: Sequence[dict]) -> list[dict]:
    """返回 ``[{"n": 页号, "excerpt": 原文摘录}, ...]``，按相关性降序、稳定排序，至多 2 页。

    返回的是列表，不是 ``{"hits": [...]}``；HTTP 接口 ``/api/related`` 负责包一层
    ``{"hits": ...}``。参数边界：query 需为 1..2600 字字符串；slides 至多 300 页，
    每项含正整数 n 与最多 2000 字的 text。
    """
    if not isinstance(query, str):
        return []
    query = query.strip()
    if not (1 <= len(query) <= MAX_QUERY_CHARS):
        return []
    if not _meaningful(query):
        return []

    pages = []
    for item in list(slides or [])[:MAX_SLIDES]:
        if not isinstance(item, dict):
            continue
        n = item.get("n")
        text = item.get("text") or ""
        if not isinstance(n, int) or isinstance(n, bool) or n <= 0:
            continue
        if not isinstance(text, str):
            continue
        text = text[:MAX_PAGE_CHARS]
        if text.strip():
            pages.append((n, text))
    if not pages:
        return []

    docs: list[str] = []
    refs: list[tuple[int, int, str]] = []  # (页 n, 页序, 块文本)
    for order, (n, text) in enumerate(pages):
        for _, chunk in _chunks(text):
            docs.append(chunk)
            refs.append((n, order, chunk))
    if not docs:
        return []

    try:
        vec = TfidfVectorizer(
            analyzer="char",
            ngram_range=(1, 1) if len(query) == 1 else (2, 3),
            lowercase=True,
            sublinear_tf=True,
        )
        matrix = vec.fit_transform(docs + [query])
    except ValueError:
        # 查询与文档都缺少有效特征（例如只有空白/符号）
        return []

    doc_mat = matrix[:-1]
    q_vec = matrix[-1]
    qn = float(q_vec.multiply(q_vec).sum()) ** 0.5
    if qn == 0.0:
        return []

    base_scores = (doc_mat @ q_vec.T).toarray().ravel() / qn

    # 命中必须有实义依据：完整英文实义词、中文实义二字片段、中文单字实义词、精确特异查询。
    q_words = {
        w.lower()
        for w in _ASCII_WORD.findall(query)
        if w.lower() not in _STOP_WORDS and not w.lower().isdigit()
    }

    def _cjk_runs(text: str) -> list[str]:
        return re.findall(r"[\u4e00-\u9fff]+", text)

    def _cjk_pairs(text: str) -> set[str]:
        out: set[str] = set()
        for run in _cjk_runs(text):
            for i in range(len(run) - 1):
                pair = run[i:i + 2]
                if pair[0] not in _STOP_WORDS and pair[1] not in _STOP_WORDS:
                    out.add(pair)
        return out

    def _cjk_singles(text: str) -> set[str]:
        return {
            c for run in _cjk_runs(text) for c in run
            if c not in _STOP_WORDS
        }

    q_pairs = _cjk_pairs(query)
    q_singles = _cjk_singles(query)
    q_flat = _norm(query).lower()
    # 精确特异查询：整串（含数字/符号）长度 >= 2，或中文单字
    q_literal = q_flat if (len(q_flat) >= 2 or len(q_singles) >= 1) else ""

    best: dict[int, _Hit] = {}
    for idx, ((n, order, chunk), base) in enumerate(zip(refs, base_scores)):
        s = float(base)
        cflat = _norm(chunk).lower()
        c_words = {w.lower() for w in _ASCII_WORD.findall(chunk)}
        c_pairs = _cjk_pairs(chunk)
        c_singles = _cjk_singles(chunk)

        matched = False
        for w in q_words:
            if w in c_words:
                s += 0.5
                matched = True
        for pair in q_pairs:
            if pair in c_pairs or pair in cflat:
                s += 0.3
                matched = True
        if q_literal and q_literal in cflat:
            s += 0.4
            matched = True
        if not matched and q_singles and len(q_singles) == 1 and q_singles <= c_singles and len(_ASCII_WORD.findall(query)) == 0 and len(q_pairs) == 0:
            s += 0.6
            matched = True
        if not matched or s <= 0.0:
            continue
        prev = best.get(n)
        if prev is None or s > prev.score:
            best[n] = _Hit(n=n, score=s, chunk_text=chunk, order=order)

    if not best:
        return []

    ranked = sorted(best.values(), key=lambda h: (-h.score, h.order, h.n))
    hits = [
        {"n": h.n, "excerpt": _excerpt(h.chunk_text, query)}
        for h in ranked[:MAX_HITS]
    ]
    return hits

# ── 主对话材料组合：命中摘录优先，剩余预算补回原文 ───────────────────────────
_PAGE_HEAD = re.compile(r"(?:^|\n\n)\[Slide (\d+)\]\n")


def _material_pages(material: str) -> list[tuple[int, str]]:
    """把 ``[Slide n]\n...`` 格式的已截断材料拆回页段；无法解析返回空列表。"""
    if not isinstance(material, str) or not material:
        return []
    heads = list(_PAGE_HEAD.finditer(material))
    if not heads or heads[0].start() != 0:
        return []
    out: list[tuple[int, str]] = []
    for i, m in enumerate(heads):
        start = m.end()
        end = heads[i + 1].start() if i + 1 < len(heads) else len(material)
        out.append((int(m.group(1)), material[start:end]))
    return out


def _slide_map(slides: Sequence[dict] | None) -> dict[int, str]:
    out: dict[int, str] = {}
    for item in list(slides or [])[:MAX_SLIDES]:
        if not isinstance(item, dict):
            continue
        n = item.get("n")
        text = item.get("text") or ""
        if not isinstance(n, int) or isinstance(n, bool) or n <= 0:
            continue
        if isinstance(text, str):
            out[n] = text[:MAX_PAGE_CHARS]
    return out


def compose_material(material: str, excerpts: Sequence[dict], budget: int = MATERIAL_BUDGET,
                     slides: Sequence[dict] | None = None, input_truncated: bool = False) -> dict:
    """组合主对话要发送的课件材料。

    参数：当前材料（可能已截断到 16000 字）、校验过的候选摘录（每项至少 ``n`` 和
    ``excerpt``）、字符预算（含 ``[Slide n]`` 页标），可选完整页文本。
    返回：``material`` 实际发送文本、``pages`` 实际使用的页号、``hitPages``/
    ``hitExcerpts`` 命中的页与逐字摘录、``inputTruncated`` 材料输入截断标记。

    规则：至多两页；摘录必须在当页（以 ``slides`` 为准）逐字存在；先放摘录并向前/向后
    补齐连续原文，再用剩余预算按原材料顺序补其它页；同一页不重复；不输出孤立页标；
    总长不超过预算。原材料里带有完整原文的页不再按 2000 字二次截断，尽量整页保留；
    ``slides``（每页前 2000 字）只用于校验摘录与补充原材料没有的页。
    """
    budget = max(0, int(budget))
    material = material if isinstance(material, str) else ""
    material_pages = _material_pages(material)[:MAX_SLIDES]
    slide_pages = _slide_map(slides)
    # 原材料里的页保留完整原文（不二次截断）；slides 页只有前 2000 字，仅在原材料缺这一页
    # 或比原材料更长（原材料该页被截断）时采用。
    pages_by_n: dict[int, str] = {}
    for n, text in material_pages:
        pages_by_n[n] = text
    for n, text in slide_pages.items():
        cur = pages_by_n.get(n)
        if cur is None or len(text) > len(cur):
            pages_by_n[n] = text

    # 输入是否被截断：显式标记、材料超过预算、或已知完整页比材料里的页短。
    truncated = bool(input_truncated) or len(material) > budget
    parsed_n = {n for n, _ in material_pages}
    for n, text in material_pages:
        full = slide_pages.get(n)
        if full is not None and len(text) < min(len(full), MAX_PAGE_CHARS):
            truncated = True
            break
    if slide_pages and any(n not in parsed_n for n in slide_pages):
        truncated = True
    incomplete = bool(material) and not material_pages

    hits: list[tuple[int, str]] = []
    seen_n: set[int] = set()
    seen_ex: set[str] = set()
    for raw in list(excerpts or []):
        if len(hits) >= MAX_HITS:
            break
        if not isinstance(raw, dict):
            continue
        n = raw.get("n")
        ex = raw.get("excerpt")
        if not isinstance(n, int) or isinstance(n, bool) or n <= 0:
            continue
        if not isinstance(ex, str) or not ex:
            continue
        if len(ex) > MAX_EXCERPT:
            ex = ex[:MAX_EXCERPT]
        page = pages_by_n.get(n)
        if page is None or ex not in page:
            continue
        # 摘录必须逐字存在于当页的候选校验文本（slides 给出的前 2000 字优先）。
        check = slide_pages.get(n)
        if check is not None and ex not in check:
            continue
        if n in seen_n or ex in seen_ex:
            continue
        seen_n.add(n)
        seen_ex.add(ex)
        hits.append((n, ex))

    out: list[str] = []
    used = 0
    used_pages: list[int] = []
    hit_pages: list[int] = []
    hit_excerpts: list[dict] = []

    def add_section(label: str, body: str) -> bool:
        nonlocal used
        sep = 2 if out else 0
        piece = label + body
        if not body.strip() or used + sep + len(piece) > budget:
            return False
        out.append(piece)
        used += sep + len(piece)
        return True

    # 1) 命中页：先保证摘录，再用预算向前补前文、向后补后文，最终保持连续原文顺序。
    #    为后面的命中页预留「页标 + 摘录」的最低额度，避免第一页吃掉预算后丢掉别的摘录。
    def _need(n: int, ex: str) -> int:
        return len(f"[Slide {n}]\n") + len(ex)

    for idx, (n, ex) in enumerate(hits):
        page = pages_by_n.get(n)
        if page is None:
            continue
        label = f"[Slide {n}]\n"
        sep = 2 if out else 0
        reserve = sum(_need(nn, ee) + 2 for nn, ee in hits[idx + 1:])
        available = budget - used - sep - reserve
        if available < len(label) + len(ex):
            continue
        offset = page.find(ex)
        if offset < 0:
            continue
        room = available - len(label) - len(ex)
        prefix = page[max(0, offset - room):offset]
        piece = label + prefix + ex
        suffix_room = available - len(piece)
        suffix = page[offset + len(ex):offset + len(ex) + suffix_room] if suffix_room > 0 else ""
        piece += suffix
        out.append(piece)
        used += sep + len(piece)
        used_pages.append(n)
        hit_pages.append(n)
        hit_excerpts.append({"n": n, "excerpt": ex})

    # 2) 用剩余预算按原材料顺序补其它页；已有页不重复，页标后必须有正文。
    #    原材料里带完整原文的页整页保留（不再按 2000 字二次截断），只受总预算限制。
    for n, text in material_pages:
        if n in used_pages or not text:
            continue
        label = f"[Slide {n}]\n"
        sep = 2 if out else 0
        room = budget - used - sep - len(label)
        if room <= 0:
            break
        body = (pages_by_n.get(n) or text)[:room]
        if not body.strip():
            continue
        if add_section(label, body):
            used_pages.append(n)

    body = "\n\n".join(out)
    mode = "retrieved" if hit_pages else "no_hits"
    if not body and material and budget > 0:
        # 材料不是标准 [Slide n] 分段时，明确退回原材料前缀，不静默发送空材料。
        body = material[:budget]
        mode = "fallback"
        truncated = truncated or len(material) > budget
    # 极端输入（材料为空且无可发送页）仍返回空串，但保留明确状态。
    return {
        "material": body,
        "pages": used_pages,
        "hitPages": hit_pages,
        "hitExcerpts": hit_excerpts,
        "chars": len(body),
        "budget": budget,
        "inputTruncated": truncated,
        "incomplete": incomplete,
        "mode": mode,
    }
