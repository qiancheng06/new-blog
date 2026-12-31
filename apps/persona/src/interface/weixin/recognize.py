"""Local-only, one attachment per process. No paths, model IDs or flags from chat."""
import io
import sys
import wave


def screenshot(data):
    from PIL import Image

    with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as image:
        if image.width * image.height > 8_000_000 or getattr(image, "n_frames", 1) != 1:
            return ""
        image.load()
        raster = image.convert("RGB")
    from rapidocr_onnxruntime import RapidOCR

    lines, _ = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1)(raster)
    if not lines or len(lines) > 8 or any(score < 0.90 for _, _, score in lines):
        return ""
    return " ".join(text for _, text, _ in lines)


def voice(data, model):
    with wave.open(io.BytesIO(data)) as sound:
        if (sound.getnchannels() != 1 or sound.getsampwidth() != 2
                or not 8000 <= sound.getframerate() <= 48000
                or not 0 < sound.getnframes() <= sound.getframerate() * 60
                or len(sound.readframes(sound.getnframes())) != 2 * sound.getnframes()):
            return ""
    from faster_whisper import WhisperModel

    recognizer = WhisperModel(model, device="cpu", compute_type="int8", local_files_only=True)
    segments, _ = recognizer.transcribe(io.BytesIO(data), language="zh", condition_on_previous_text=False)
    parts = []
    for segment in segments:
        if segment.no_speech_prob > 0.5 or segment.avg_logprob < -1:
            return ""
        parts.append(segment.text)
    return "".join(parts)


if __name__ == "__main__":
    raw = sys.stdin.buffer.read()
    result = screenshot(raw) if sys.argv[1] == "image" else voice(raw, sys.argv[2])
    sys.stdout.buffer.write(result.strip().encode("utf-8"))
