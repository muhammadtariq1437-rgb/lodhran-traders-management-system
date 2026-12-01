"""Generates one voice clip per caption with Kokoro TTS. Usage: python3 make-narration.py <outdir> [voice]"""
import json, sys, os, soundfile as sf
from kokoro_onnx import Kokoro
out = sys.argv[1]; voice = sys.argv[2] if len(sys.argv) > 2 else "am_michael"
os.makedirs(out, exist_ok=True)
k = Kokoro("/home/claude/tts/kokoro-v1.0.onnx", "/home/claude/tts/voices-v1.0.bin")
lines = json.load(open(os.path.join(os.path.dirname(__file__), "narration.json")))
manifest = {}
for i, (key, text) in enumerate(lines.items()):
    s, sr = k.create(text, voice=voice, speed=0.9, lang="en-us")
    f = os.path.join(out, f"n{i:02d}.wav"); sf.write(f, s, sr)
    manifest[key] = {"file": f, "dur": round(len(s) / sr, 3)}
json.dump(manifest, open(os.path.join(out, "manifest.json"), "w"), indent=1)
print(len(manifest), "clips,", round(sum(v["dur"] for v in manifest.values())), "s")
