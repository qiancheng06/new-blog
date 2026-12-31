"""Dedicated persona process. Only the official plugin talks to iLink."""
import asyncio
import base64
import hashlib
import hmac
import http.client
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time

ID = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.@-]{0,127}")
FALLBACK = "未能可靠读取这条消息，请直接发文字，例如「明天 14:30 交报告」。"
RETRY = "暂时无法核实 Today 的处理结果，请稍后重发原消息或核对码。"
MAX_IMAGE = 5 * 1024 * 1024
MAX_AUDIO = 1024 * 1024


def millis():
    return time.time_ns() // 1_000_000


def load_plugin(home):
    # Pin private helpers. Do not import a user's normal gateway, profiles or agent tools.
    path = home / "plugins" / "weixin"
    hashes = {
        "adapter.py": "aca6caa2fe358ae1f8446763364a351db447cdd91eea6343a8a5148565b52732",
        "__init__.py": "b70dd6da045106768acb13acba7e6aa3dceeddce6a453fba628767889d946464",
        "_i18n.py": "53dc82fff1b39aedaa9b2bdd382cdf6540d3b7c7d87255bf2a857228710aff7a",
    }
    for name, expected in hashes.items():
        file = (path / name).resolve(strict=True)
        if not file.is_relative_to(home.resolve()) or hashlib.sha256(
                file.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != expected:
            raise RuntimeError("Unverified weixin plugin version")
    spec = importlib.util.spec_from_file_location("persona_weixin", path / "__init__.py")
    package = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = package
    spec.loader.exec_module(package)
    return package.adapter


def post_today(payload, port, key):
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    stamp = f"{millis()}.{secrets.token_hex(16)}"
    signature = hmac.new(key, f"persona.weixin.{stamp}.".encode() + body, "sha256").hexdigest()
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        connection.request("POST", "/weixin", body, {
            "Content-Type": "application/json", "Authorization": f"Weixin {stamp}.{signature}",
        })
        response = connection.getresponse()
        data = response.read(4096)
        expected = hmac.new(key, f"reply.{signature}.".encode() + data, "sha256").hexdigest()
        if response.status != 200 or not hmac.compare_digest(expected, response.getheader("X-Weixin-Reply", "")):
            raise ValueError("Cannot verify reply")
        return data.decode()
    finally:
        connection.close()


def recognize(data, kind, model):
    # Never pass profile credentials on to the OCR/STT libraries.
    env = {k: os.environ[k] for k in ("PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR") if k in os.environ}
    env["HF_HUB_OFFLINE"] = "1"
    proc = subprocess.run(
        [sys.executable, "-B", str(Path(__file__).with_name("recognize.py")), kind, model],
        env=env, input=data, capture_output=True, timeout=45, check=True,
    )
    return proc.stdout.decode().strip()


async def read_item(plugin, session, item, ocr, model):
    item_type = item.get("type")
    if type(item_type) is not int or item_type not in (1, 2, 3) or item.get("ref_msg"):
        return None
    kind = {1: "text", 2: "image", 3: "voice"}[item_type]
    field = kind + "_item"
    if any(key.endswith("_item") and key != field for key in item):
        return None
    part = item.get(field)
    if not isinstance(part, dict) or part.get("ref_msg"):
        return None
    media = part.get("media")
    if kind == "text" and media is not None:
        return None
    if kind == "text" or (kind == "voice" and media in (None, {})):
        return kind, part.get("text")
    if not isinstance(media, dict) or (kind == "image" and not ocr) or (kind == "voice" and not model):
        return None

    # No user-supplied URL, filename or filesystem cache. Use the plugin's fixed
    # CDN query path, redirect guards, bounded downloader and built-in decryptor.
    query = media.get("encrypt_query_param")
    if not isinstance(query, str) or not 0 < len(query) <= 8192:
        return None
    key = media.get("aes_key")
    if kind == "image" and part.get("aeskey"):
        key = base64.b64encode(bytes.fromhex(part["aeskey"])).decode("ascii")
    if not isinstance(key, str) or not 1 <= len(key) <= 64:
        return None
    plugin._parse_aes_key(key)
    limit = MAX_IMAGE if kind == "image" else MAX_AUDIO
    size = part.get("file_size", 0)
    if type(size) is not int or not 0 <= size <= limit:
        return None
    data = await plugin._download_and_decrypt_media(
        session, cdn_base_url=plugin.WEIXIN_CDN_BASE_URL, encrypted_query_param=query,
        aes_key_b64=key, full_url=None, timeout_seconds=8,
    )
    if not data or len(data) > limit:
        return None
    if kind == "voice":
        if data.startswith((b"\x02#!SILK_V3", b"#!SILK_V3")):
            data = plugin._transcode_silk_to_wav_bytes(data)
        if not data or not data.startswith(b"RIFF") or len(data) > 6_000_128:
            return None
    return kind, await asyncio.to_thread(recognize, data, kind, model)


class Bridge:
    def __init__(self, plugin, session, env):
        self.plugin = plugin
        self.session = session
        self.owner = env["WEIXIN_ALLOWED_USERS"]
        self.bot = env["WEIXIN_ACCOUNT_ID"]
        self.key = env["TODAY_WEIXIN_SECRET"].encode()
        self.port = int(env.get("TODAY_WEIXIN_PORT", "18643"))
        self.token = env["WEIXIN_TOKEN"]
        self.ocr = env.get("TODAY_WEIXIN_OCR") == "1"
        self.model = env.get("TODAY_WEIXIN_STT_DIR", "")
        if (not ID.fullmatch(self.owner) or not ID.fullmatch(self.bot) or self.owner == self.bot
                or not self.token or not re.fullmatch(rb"[a-f0-9]{64}", self.key) or len(set(self.key)) < 8
                or env.get("WEIXIN_DM_POLICY") != "allowlist" or env.get("WEIXIN_GROUP_POLICY") != "disabled"
                or env.get("WEIXIN_ALLOW_ALL_USERS", "false") != "false" or not 0 < self.port <= 65535):
            raise ValueError("Invalid persona binding")
        if self.model and not (Path(self.model).is_absolute() and Path(self.model).is_dir()):
            self.model = ""

    async def accept(self, msg):
        if not isinstance(msg, dict):
            return
        peer, sent, mid, context = (msg.get(key) for key in
                                    ("from_user_id", "create_time_ms", "message_id", "context_token"))
        types = [msg[key] for key in ("msg_type", "message_type") if key in msg]
        if (peer != self.owner or msg.get("to_user_id") != self.bot or msg.get("chat_id", peer) != peer
                or msg.get("room_id") or msg.get("chat_room_id") or msg.get("group_id")
                or not types or any(type(t) is not int or t != 1 for t in types)
                or msg.get("message_state", 2) != 2
                or type(mid) not in (str, int) or not mid or not ID.fullmatch(str(mid))
                or type(sent) is not int or not -30_000 <= millis() - sent < 300_000
                or not isinstance(context, str) or not context.strip()):
            return
        items = msg.get("item_list")
        result = None
        if (not msg.get("ref_msg") and isinstance(items, list) and len(items) == 1
                and isinstance(items[0], dict)):
            try:
                result = await read_item(self.plugin, self.session, items[0], self.ocr, self.model)
            except Exception:
                pass  # Corrupt/unsupported, timeout, missing local capability. Never echo the exception.
        reply = FALLBACK
        if result:
            kind, text = result
            if isinstance(text, str) and text.strip() and len(text.encode("utf-16-le", "replace")) <= 4096:
                payload = dict(account=self.bot, sender=peer, chat=peer, message=str(mid),
                               sentAt=sent, kind=kind, text=text)
                try:
                    reply = await asyncio.to_thread(post_today, payload, self.port, self.key)
                except (OSError, http.client.HTTPException, ValueError):
                    reply = RETRY

        # Low-level text only. Gateway send() interprets paths and Markdown as attachments.
        try:
            response = await self.plugin._send_message(
                self.session, base_url=self.plugin.ILINK_BASE_URL, token=self.token, to=peer,
                text=reply, context_token=context, client_id="hermes-weixin-" + secrets.token_hex(16))
            if response.get("ret") or response.get("errcode"):
                raise ValueError()
        except Exception:
            print("Weixin reply unavailable. Resend from the bound chat.", file=sys.stderr)

    async def poll(self, home):
        p = self.plugin
        cursor = p._load_sync_buf(home, self.bot)
        while True:
            try:
                response = await p._get_updates(self.session, base_url=p.ILINK_BASE_URL, token=self.token,
                                                sync_buf=cursor, timeout_ms=p.LONG_POLL_TIMEOUT_MS + p.LONG_POLL_GRACE_MS)
                ret, error = response.get("ret"), response.get("errcode")
                if ret or error:
                    if p._is_session_expired(response, ret, error):
                        raise SystemExit("Weixin session expired. Stopped.")
                    raise ValueError()
                for msg in response.get("msgs") or []:
                    await self.accept(msg)
                next_cursor = response.get("get_updates_buf")
                if next_cursor and next_cursor != cursor:
                    p._save_sync_buf(home, self.bot, next_cursor)
                    cursor = next_cursor
            except Exception:
                print("Weixin poll unavailable. Retrying in 10s.", file=sys.stderr)
                await asyncio.sleep(10)


async def main():
    if os.environ.get("TODAY_WEIXIN_ENABLED") != "1":
        print("Weixin disabled")
        return
    home = Path(os.environ["HERMES_HOME"])
    if not home.is_absolute() or home.resolve().parts[-2:] != ("profiles", "persona"):
        raise SystemExit("Dedicated profiles/persona home required")
    plugin = load_plugin(home)
    async with plugin.aiohttp.ClientSession(trust_env=False) as session:
        await Bridge(plugin, session, os.environ).poll(str(home))


if __name__ == "__main__":
    asyncio.run(main())
