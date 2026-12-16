#!/usr/bin/env python3
"""InkChat 启动器：密钥从钥匙串注入 -> 仅监听 127.0.0.1 与 en0 的 Wi-Fi 地址，LAN 需扫码配对。

不打印配对码与 API 密钥。
"""

import getpass
import io
import os
import secrets
import socket
import subprocess
import sys
from urllib.parse import urlsplit

PORT = 8000
KEYCHAIN_SERVICE = "InkChat-OpenCode-Go"
COOKIE_NAME = "inkchat_pair"


def _fail(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)


def _load_api_key() -> None:
    """没有 OPENCODE_API_KEY 时用 security 从钥匙串读取并注入环境变量。"""
    if os.environ.get("OPENCODE_API_KEY", "").strip():
        return
    key = ""
    try:
        key = subprocess.check_output(
            [
                "security",
                "find-generic-password",
                "-a",
                getpass.getuser(),
                "-s",
                KEYCHAIN_SERVICE,
                "-w",
            ],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except Exception:
        key = ""
    if not key:
        _fail(
            "未读取到 OPENCODE_API_KEY。请先执行：\n"
            f"  security add-generic-password -a {getpass.getuser()} -s {KEYCHAIN_SERVICE} -w <你的密钥>\n"
            "或设置环境变量 OPENCODE_API_KEY 后重新启动。"
        )
    os.environ["OPENCODE_API_KEY"] = key


_load_api_key()

from app import app  # noqa: E402  （必须在注入环境变量之后导入）

import uvicorn  # noqa: E402
from fastapi import Request  # noqa: E402
from fastapi.responses import HTMLResponse, RedirectResponse, Response  # noqa: E402


def _lan_ip() -> str:
    try:
        ip = subprocess.check_output(
            ["ipconfig", "getifaddr", "en0"], text=True, stderr=subprocess.DEVNULL
        ).strip()
    except Exception:
        ip = ""
    return ip or "127.0.0.1"


LAN_IP = _lan_ip()
LOCAL_HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
ALLOWED_HOSTS = LOCAL_HOSTS | {f"{LAN_IP}:{PORT}"}
NO_STORE = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}

# 每次启动重新生成的临时配对码 / 独立随机会话 Cookie
PAIR_CODE = secrets.token_urlsafe(24)
PAIR_COOKIE = secrets.token_urlsafe(32)
PAIR_PATH = f"/pair/{PAIR_CODE}"
PAIR_URL = f"http://{LAN_IP}:{PORT}{PAIR_PATH}"
SCAN_HINT = (
    f"未配对：请在 iPad 上扫描配对二维码后重试"
    f"（二维码仅限本机查看：http://127.0.0.1:{PORT}/ipad.png）。"
)


def _qr_png(data: str) -> bytes:
    try:
        import qrcode
    except ImportError:
        _fail("缺少 qrcode 库：请执行 pip install qrcode pillow 后重试。")
    buffer = io.BytesIO()
    qrcode.make(data).save(buffer, format="PNG")
    return buffer.getvalue()


QR_PNG = _qr_png(PAIR_URL)


def _origin_netloc(value: str) -> str:
    try:
        return urlsplit(value).netloc.lower()
    except ValueError:
        return ""


def _forbidden(message: str) -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><meta charset='utf-8'><title>403 未授权</title>"
        "<h1>403 未授权</h1><p>" + message + "</p>",
        status_code=403,
        headers=NO_STORE,
    )


@app.middleware("http")
async def lan_guard(request: Request, call_next):
    host = request.headers.get("host", "").strip().lower()
    if host not in ALLOWED_HOSTS:
        return _forbidden("Host 不被允许，请使用本机地址或 Wi-Fi 地址访问。")

    method = request.method.upper()
    path = request.url.path

    # 拒绝跨站写请求（含跨站 POST）
    if method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("sec-fetch-site", "").lower() == "cross-site":
            return _forbidden("已拒绝跨站请求。")
        origin = request.headers.get("origin")
        if origin and _origin_netloc(origin) not in ALLOWED_HOSTS:
            return _forbidden("已拒绝跨站请求。")

    client = request.client.host if request.client else ""
    is_local = client in ("127.0.0.1", "::1")

    # 本机直连 + 本机 Host：直接放行；二维码在本机直接返回，避免被根路径静态挂载吞掉
    if is_local and host in LOCAL_HOSTS:
        if path == "/ipad.png":
            if method not in ("GET", "HEAD"):
                return _forbidden("二维码仅支持 GET 请求。")
            return Response(content=QR_PNG, media_type="image/png", headers=NO_STORE)
        return await call_next(request)

    # 以下均为 LAN 请求
    # /api/providers：局域网配对后只读，写入由 app.py 二次校验本机回环对端、Host、Origin 与 JSON。
    if path == "/api/providers" and method in ("GET", "HEAD"):
        cookie = request.cookies.get(COOKIE_NAME, "")
        if cookie and secrets.compare_digest(
            cookie.encode("utf-8", "surrogatepass"),
            PAIR_COOKIE.encode("utf-8", "surrogatepass"),
        ):
            return await call_next(request)
        return _forbidden(SCAN_HINT)

    if path.startswith("/pair/"):
        if method not in ("GET", "HEAD"):
            return _forbidden("配对仅支持 GET 请求。")
        if secrets.compare_digest(
            path[len("/pair/"):].encode("utf-8", "surrogatepass"),
            PAIR_CODE.encode("utf-8", "surrogatepass"),
        ):
            response = RedirectResponse("/", status_code=303, headers=NO_STORE)
            response.set_cookie(
                COOKIE_NAME,
                PAIR_COOKIE,
                max_age=12 * 60 * 60,
                path="/",
                httponly=True,
                samesite="strict",
                secure=False,
            )
            return response
        return _forbidden("配对码无效或已过期，请重新扫描二维码。")

    if path == "/ipad.png":
        return _forbidden("二维码仅限本机查看。")

    cookie = request.cookies.get(COOKIE_NAME, "")
    if cookie and secrets.compare_digest(
        cookie.encode("utf-8", "surrogatepass"),
        PAIR_COOKIE.encode("utf-8", "surrogatepass"),
    ):
        return await call_next(request)
    return _forbidden(SCAN_HINT)


def _listen(ip: str) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((ip, PORT))
    sock.listen(128)
    sock.set_inheritable(True)
    return sock


def main() -> None:
    sockets = [_listen("127.0.0.1")]
    if LAN_IP != "127.0.0.1":
        try:
            sockets.append(_listen(LAN_IP))
        except OSError as exc:
            print(f"提示：无法绑定 {LAN_IP}:{PORT}（{exc}），本次仅本机可用。", file=sys.stderr)

    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=PORT,
        proxy_headers=False,
        access_log=False,
        log_level="info",
        server_header=False,
    )
    print(f"InkChat 已启动，本机查看配对二维码：http://127.0.0.1:{PORT}/ipad.png")
    uvicorn.Server(config).run(sockets=sockets)


if __name__ == "__main__":
    main()
