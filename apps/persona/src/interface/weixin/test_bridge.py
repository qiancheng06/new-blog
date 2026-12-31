"""In-process plugin substitute, synthetic IDs, ephemeral loopback listener started by contract.ts."""
import asyncio
import io
import os
import re
import sys
from unittest.mock import patch

import bridge


class FakePlugin:
    ILINK_BASE_URL = "test.invalid"
    WEIXIN_CDN_BASE_URL = "test.invalid"
    LONG_POLL_TIMEOUT_MS = LONG_POLL_GRACE_MS = 1

    def __init__(self):
        self.sent = []
        self.downloads = 0
        self.data = b"corrupt"
        self.cursor = "before"

    @staticmethod
    def _parse_aes_key(key):
        assert key == "synthetic"

    async def _download_and_decrypt_media(self, session, **kw):
        assert kw["full_url"] is None and kw["encrypted_query_param"] == "opaque"
        self.downloads += 1
        if isinstance(self.data, Exception):
            raise self.data
        return self.data

    async def _send_message(self, session, **kw):
        assert kw["to"] == "demo@im.wechat" and kw["context_token"] == "inbound-only"
        self.sent.append(kw["text"])
        return {"ret": 0}

    def _load_sync_buf(self, home, bot):
        return self.cursor

    def _save_sync_buf(self, home, bot, cursor):
        self.cursor = cursor

    async def _get_updates(self, session, **kw):
        if kw["sync_buf"] == "after":
            raise asyncio.CancelledError
        return {"msgs": self.messages, "get_updates_buf": "after"}


def code(reply):
    result = re.search(r"确认 ([a-f0-9]{8})", reply)
    assert result, reply
    return result[1]


async def check():
    port, now, key = sys.argv[1:4]
    bridge.millis = lambda: int(now)
    plugin = FakePlugin()
    env = dict(WEIXIN_ACCOUNT_ID="demo@im.bot", WEIXIN_ALLOWED_USERS="demo@im.wechat",
               TODAY_WEIXIN_SECRET=key, TODAY_WEIXIN_PORT=port, WEIXIN_TOKEN="test-only",
               WEIXIN_DM_POLICY="allowlist", WEIXIN_GROUP_POLICY="disabled")
    app = bridge.Bridge(plugin, None, env)
    mid = 100
    media = {"encrypt_query_param": "opaque", "aes_key": "synthetic"}
    image = dict(type=2, image_item=dict(media=media))
    text = lambda s: dict(type=1, text_item={"text": s})
    voice = lambda s: dict(type=3, voice_item={"text": s})

    def message(item, **kw):
        nonlocal mid
        mid += 1
        return dict(from_user_id=app.owner, to_user_id=app.bot, message_type=1, message_state=2,
                    message_id=mid, create_time_ms=int(now), context_token="inbound-only", item_list=[item]) | kw

    async def send(item, **kw):
        count = len(plugin.sent)
        await app.accept(message(item, **kw))
        assert len(plugin.sent) == count + 1
        return plugin.sent[-1]

    for extra in [dict(from_user_id="fake"), dict(to_user_id="wrong"), dict(room_id="r"), dict(chat_room_id="r"),
                  dict(chat_id="wrong"), dict(context_token=""), dict(message_type=2), dict(message_state=1),
                  dict(msg_type=2), dict(message_type=True),
                  dict(message_id=None), dict(create_time_ms=int(now)-300001), dict(create_time_ms=None)]:
        await app.accept(message(image, **extra))
    assert not plugin.sent and plugin.downloads == 0
    assert await send(image) == bridge.FALLBACK
    assert await send(voice("")) == bridge.FALLBACK
    assert await send(dict(type=3, voice_item=dict(media=media, text="明天 14:00 不可信"))) == bridge.FALLBACK
    assert await send(dict(type=4, file_item={"file_name": "bad"})) == bridge.FALLBACK
    assert await send(text("明天 10:00 报到") | {"ref_msg": image}) == bridge.FALLBACK
    assert await send(image, item_list=[image, text("确认 abcd1234")]) == bridge.FALLBACK
    assert await send(dict(type=2, image_item={"media": {"full_url": "file:///anything"}})) == bridge.FALLBACK
    assert "请发" in await send(text("/approve"))
    assert not plugin.downloads
    plugin.messages = [message(voice("今天下午两点半听讲座"))]
    plugin.messages[0]["msg_type"] = plugin.messages[0].pop("message_type")
    try:
        await app.poll("synthetic")
    except asyncio.CancelledError:
        pass
    assert plugin.cursor == "after"
    preview = plugin.sent[-1]
    assert "14:30" in preview and "语音转写" in preview, preview
    command = "确认 " + code(preview)
    assert "请发" in await send(voice(command))
    assert await send(dict(type=1, text_item=dict(text=command, media=media))) == bridge.FALLBACK
    assert "已加入" in await send(text(command))
    assert "不重复" in await send(text(command))

    app.ocr = True
    for bad in [TimeoutError(), b"", b"x" * (bridge.MAX_IMAGE + 1), b"not a png"]:
        plugin.data = bad
        assert await send(image) == bridge.FALLBACK
    assert plugin.downloads == 4
    # With raw audio present the platform transcript must never win, even
    # when it looks like a valid action. Only the local recognizer can propose.
    app.model = "synthetic-model"
    plugin.data = b"RIFFsynthetic"
    with patch.object(bridge, "recognize", return_value="明天上午十点十五分买菜") as stt:
        audio = await send(dict(type=3, voice_item=dict(media=media, text=command)))
        stt.assert_called_once_with(plugin.data, "voice", app.model)
        assert "买菜" in audio and "10:15" in audio
        assert "已取消" in await send(text("取消 " + code(audio)))
    plugin.data = b"not audio"
    assert await send(dict(type=3, voice_item=dict(media=media, text=command))) == bridge.FALLBACK
    app.model = ""
    if "--ocr" in sys.argv:
        from PIL import Image, ImageDraw, ImageFont

        img = Image.new("RGB", (750, 112), "white")
        font = ImageFont.truetype(os.environ.get("TEST_CJK_FONT", "C:/Windows/Fonts/msyh.ttc"), 52)
        ImageDraw.Draw(img).text((24, 16), "明天 09:30 取快递", fill="black", font=font)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        plugin.data = buf.getvalue()
        result = await send(image)
        assert "截图识别" in result and "09:30" in result and "取快递" in result, result
        assert "已加入" in await send(text("确认 " + code(result)))
        print("Synthetic PNG → RapidOCR → Today passed")
    print("Synthetic iLink → voice transcript → text confirmation passed")


if __name__ == "__main__":
    asyncio.run(check())
