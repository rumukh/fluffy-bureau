"""English voice-over, made locally: VoxCPM2 speech, Whisper QA, loudness and Rhubarb mouth cues.

Inputs: packages/content/locales/en/voice-manifest.json (C's English manifest) and casting.en.json
(each character's reference clip, chosen by audition_en.py). Every line is cloned from its
character's reference with the line's delivery as style guidance, in several takes; the take
Whisper understands best is kept. Masters stay outside the repo (T20).

  1. FluffyVoice:  python tools/assets/voice/synth_en.py synth [--only ID,ID] [--packs shared,prologue] [--takes 2]
  2. Whisper venv: python tools/assets/voice/asr_batch.py <masters>/asr-jobs.json <masters>/asr.json
  3. FluffyVoice:  python tools/assets/voice/synth_en.py finish      (pick takes, encode, cues, index)
  4. FluffyVoice:  python tools/assets/voice/synth_en.py synth --retake   (new takes where QA failed),
                   then 2 and 3 again.

Outputs: assets/voice/en/<pack>/<id>.<key>.mp3 and .cues.json, and assets/voice/en/index.json.
`key` hashes the spoken text, the reference clip, the style and the engine settings, so changed
text or casting is resynthesized and stale files are removed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

# VoxCPM2 compiles itself (torch.compile with CUDA graphs) when triton-windows is installed, which is
# several times faster than eager. torch 2.8 on Windows needs inductor's regular CUDA launcher: the
# static one overflows a 32-bit C long.
os.environ.setdefault("TORCHINDUCTOR_USE_STATIC_CUDA_LAUNCHER", "0")

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
sys.path.insert(0, str(HERE))
from synth import duration, encode, loudness, offline_pack, speech_span  # noqa: E402

MANIFEST = REPO / "packages/content/locales/en/voice-manifest.json"
CASTING = HERE / "casting.en.json"
OUT = REPO / "assets/voice/en"
INDEX = OUT / "index.json"
ROOT = Path("F:/AI/GameAssets/fluffy-bureau/voice-en")
MASTERS = ROOT / "masters"
MODEL_DIR = Path("C:/AI/FluffyVoice/models/VoxCPM2")
RHUBARB = Path("C:/AI/Rhubarb/Rhubarb-Lip-Sync-1.14.0-Windows/rhubarb.exe")
MAX_TAKES = 8
PASS_WER = 0.12
LICENCE = ("Generated locally with VoxCPM2 (openbmb/VoxCPM2, Apache-2.0 weights). Each voice was designed from a text "
           "description; no real person's voice was cloned. No third-party copyright.")


def load(p: Path, default=None):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def save(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(p)


def plan(manifest: dict, casting: dict) -> list[dict]:
    """One job per recorded line: text, voice, style and the content key of its audio."""
    eng = casting["engine"]
    jobs = []
    for e in manifest["entries"]:
        if e.get("sameAudioAs"):
            continue
        if any("\u0400" <= ch <= "\u04ff" for ch in e["ttsText"]):
            continue  # not translated yet (the content build reports it); never voice Russian text in English
        spk = casting["speakers"].get(e["speaker"])
        if not spk or not spk.get("reference"):
            raise SystemExit(f"no English reference voice for {e['speaker']} ({e['id']}); run audition_en.py select")
        style = casting["delivery"].get(e.get("delivery") or "neutral", "")
        ref = spk["reference"]
        key = hashlib.sha256(json.dumps({"text": e["ttsText"], "ref": ref["sha256"], "style": style, "model": eng["revision"],
                                         "cfg": eng["cfg"], "steps": eng["steps"]}, sort_keys=True).encode()).hexdigest()[:10]
        jobs.append({"id": e["id"], "key": key, "speaker": e["speaker"], "text": e["ttsText"], "style": style,
                     "reference": str(ROOT / ref["file"]), "entry": e})
    return jobs


def take_path(job: dict, n: int) -> Path:
    return MASTERS / f"{job['id']}.{job['key']}.t{n}.wav"


# ------------------------------------------------------------------ how well a take was understood

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
# Whisper writes American spelling; coined names come back as their sound-alikes.
SAME = {"cozy": "cosy", "color": "colour", "colors": "colours", "favorite": "favourite", "gray": "grey", "mom": "mum",
        "practice": "practise", "license": "licence", "milliliters": "millilitres", "liters": "litres", "meters": "metres",
        "centimeters": "centimetres", "neighbor": "neighbour", "dr": "doctor", "mr": "mister", "mrs": "missus", "ok": "okay",
        "russells": "rustles", "russels": "rustles", "russell": "rustle", "russel": "rustle", "flickr": "flicker", "tales": "tails"}
# Coined names a sound-alike must not stand in for (Soundex hears «Watsony» and «Watson» as one word).
STRICT = {"watsony", "toasty", "fluffkin", "fluffington"}


def spoken_number(n: int) -> str:
    """British English: 180 -> one hundred and eighty."""
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        return ONES[n // 100] + " hundred" + ("" if n % 100 == 0 else " and " + spoken_number(n % 100))
    if n < 10000:
        return spoken_number(n // 1000) + " thousand" + ("" if n % 1000 == 0 else (" and " if n % 1000 < 100 else " ") + spoken_number(n % 1000))
    return str(n)


def norm_words(text: str) -> list[str]:
    s = unicodedata.normalize("NFKD", text.lower()).replace("’", "'")
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("'", "")
    s = re.sub(r"\d+", lambda m: f" {spoken_number(int(m.group()))} ", s)
    out = []
    for w in re.sub(r"[^a-z ]+", " ", s.replace("-", " ")).split():
        w = SAME.get(w, w)
        out.append(re.sub(r"iz(e|es|ed|ing|ation)$", r"is\1", w))
    return out


def soundex(w: str) -> str:
    codes = {**dict.fromkeys("bfpv", "1"), **dict.fromkeys("cgjkqsxz", "2"), **dict.fromkeys("dt", "3"), "l": "4",
             **dict.fromkeys("mn", "5"), "r": "6"}
    out, last = w[0], codes.get(w[0], "")
    for c in w[1:]:
        code = codes.get(c, "")
        if code and code != last:
            out += code
        if c not in "hw":
            last = code
    return (out + "000")[:4]


def heard_error(want: str, heard: str) -> float:
    """Word error rate that forgives what speech recognition cannot tell apart in isolated speech:
    sound-alike words (Berry/Barry, Tails/Tales), compounds (paw print/pawprint), numbers and spelling."""
    ref, hyp = norm_words(want), norm_words(heard)
    if not ref:
        return 0.0 if not hyp else 1.0
    if "".join(ref) == "".join(hyp):
        return 0.0
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            sub = 0 if r == h or (r not in STRICT and soundex(r) == soundex(h)) else 1
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + sub)
    return d[len(hyp)] / len(ref)


def seed_of(job: dict, n: int) -> int:
    return int(hashlib.sha256(f"{job['id']}:{job['key']}:{n}".encode()).hexdigest()[:8], 16)


def synth(a) -> None:
    import soundfile as sf  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from voxcpm import VoxCPM  # noqa: PLC0415

    casting, manifest = load(CASTING), load(MANIFEST)
    index = load(INDEX, {"lines": {}})
    asr = load(MASTERS / "asr.json", {})
    only = set(filter(None, a.only.split(",")))
    packs = set(filter(None, a.packs.split(",")))
    jobs = [j for j in plan(manifest, casting)
            if (not only or j["id"] in only) and (not packs or packs.intersection(j["entry"].get("packs", [])))]
    work = []
    for j in jobs:
        prev = index["lines"].get(j["id"])
        if not a.retake and prev and prev.get("key") == j["key"] and (OUT / prev["file"]).exists():
            continue
        have = [n for n in range(MAX_TAKES) if take_path(j, n).exists()]
        want = a.takes
        if a.retake:
            heard = [heard_error(j["text"], r["heard"]) if (r := asr.get(f"{j['id']}.{j['key']}.t{n}")) else 1.0 for n in have]
            if heard and min(heard) <= PASS_WER:
                continue
            want = min(MAX_TAKES, len(have) + a.takes)
        for n in range(want):
            if not take_path(j, n).exists():
                work.append((j, n))
    print(f"{len(work)} takes to synthesize for {len({j['id'] for j, _ in work})} lines", flush=True)
    if work:
        eng = casting["engine"]
        torch.backends.cuda.matmul.allow_tf32 = True
        model = VoxCPM.from_pretrained(str(MODEL_DIR), load_denoiser=False, local_files_only=True)
        MASTERS.mkdir(parents=True, exist_ok=True)
        t0 = datetime.now()
        for i, (j, n) in enumerate(work, 1):
            seed = seed_of(j, n)
            torch.manual_seed(seed)
            np.random.seed(seed % 2**32)
            text = f"({j['style']}){j['text']}" if j["style"] else j["text"]
            wav = model.generate(text=text, reference_wav_path=j["reference"], cfg_value=eng["cfg"],
                                 inference_timesteps=eng["steps"], retry_badcase=True)
            sf.write(take_path(j, n), np.asarray(wav, dtype=np.float32), model.tts_model.sample_rate)
            if i % 20 == 0 or i == len(work):
                rate = (datetime.now() - t0).total_seconds() / i
                print(f"[{i}/{len(work)}] {j['id']} t{n}  ~{rate:.1f}s/take, ~{rate * (len(work) - i) / 60:.0f} min left", flush=True)
    jobs_out = [{"id": f"{j['id']}.{j['key']}.t{n}", "wav": str(take_path(j, n)), "text": j["text"]}
                for j in plan(manifest, casting) for n in range(MAX_TAKES) if take_path(j, n).exists()]
    save(MASTERS / "asr-jobs.json", jobs_out)
    print(f"next: asr_batch.py {MASTERS / 'asr-jobs.json'} {MASTERS / 'asr.json'}")


def rhubarb(wav16: Path, text: str, out: Path) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        dialog = Path(tmp) / "dialog.txt"
        dialog.write_text(text, encoding="utf-8")
        done = subprocess.run([str(RHUBARB), "-q", "-f", "json", "-r", "pocketSphinx", "-d", str(dialog), "--threads", "2",
                               "-o", str(out), str(wav16)], capture_output=True, text=True)
        if done.returncode:
            raise RuntimeError(f"rhubarb failed for {wav16}: {done.stderr[-300:]}")
    return load(out)


def finish(a) -> None:
    casting, manifest = load(CASTING), load(MANIFEST)
    asr = load(MASTERS / "asr.json", {})
    index = load(INDEX, {"format": "fluffy-voice-index", "schema": 1, "locale": "en", "lines": {}})
    eng, post = casting["engine"], casting["postprocess"]
    jobs = plan(manifest, casting)
    failed, todo = [], []
    for j in jobs:
        takes = [(n, asr.get(f"{j['id']}.{j['key']}.t{n}")) for n in range(MAX_TAKES) if take_path(j, n).exists()]
        heard = [(n, {**r, "wer": round(heard_error(j["text"], r["heard"]), 4)}) for n, r in takes if r]
        if not heard:
            failed.append({"id": j["id"], "reason": "no recognised take"})
            continue
        n, best = min(heard, key=lambda x: (x[1]["wer"], -(x[1]["avg_logprob"] or -9)))
        if best["wer"] > PASS_WER:
            failed.append({"id": j["id"], "want": j["text"], "heard": best["heard"], "wer": best["wer"]})
            if not a.accept_failed:
                continue
        prev = index["lines"].get(j["id"])
        if prev and prev.get("key") == j["key"] and prev.get("take") == n and (OUT / prev["file"]).exists() and (OUT / prev["cues"]).exists():
            continue
        todo.append((j, n, best))

    def build(item):
        j, n, best = item
        e = j["entry"]
        pack = offline_pack(e.get("packs", []))
        rel = f"{pack}/{j['id']}.{j['key']}"
        master = take_path(j, n)
        mp3, cues = OUT / f"{rel}.mp3", OUT / f"{rel}.cues.json"
        span = speech_span(master, threshold_db=-45.0, pad=0.08)
        lufs = encode(master, mp3, post, span)
        dur = duration(mp3)
        with tempfile.TemporaryDirectory() as tmp:
            wav16 = Path(tmp) / "line.wav"
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(mp3), "-ac", "1", "-ar", "16000", str(wav16)], check=True)
            track = rhubarb(wav16, j["text"], cues)
        track["metadata"] = {"soundFile": mp3.name, "duration": round(dur, 3)}
        save(cues, track)
        return j, n, best, pack, rel, dur, lufs

    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        for k, (j, n, best, pack, rel, dur, lufs) in enumerate(pool.map(build, todo), 1):
            e = j["entry"]
            prev = index["lines"].get(j["id"])
            if prev and prev.get("file") != f"{rel}.mp3":
                for old in (prev.get("file"), prev.get("cues")):
                    if old and (OUT / old).exists():
                        (OUT / old).unlink()
            ref = casting["speakers"][j["speaker"]]["reference"]
            index["lines"][j["id"]] = {
                "id": j["id"], "revision": e.get("revision", 1), "ttsHash": e.get("ttsHash"), "speaker": j["speaker"],
                "voice": f"voxcpm2:{j['speaker']}", "key": j["key"], "take": n, "pack": pack, "file": f"{rel}.mp3",
                "cues": f"{rel}.cues.json", "durationMs": round(dur * 1000), "lufs": round(lufs, 1),
                "qa": {"heard": best["heard"], "wer": best["wer"]},
                "provenance": {"tool": f"VoxCPM2 ({eng['model']}@{eng['revision'][:12]}, cfg {eng['cfg']}, {eng['steps']} steps) via tools/assets/voice/synth_en.py",
                               "voice": f"{j['speaker']} reference {ref['candidate']} sha256:{ref['sha256'][:16]}",
                               "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "licence": LICENCE,
                               "notes": "Best of several takes by Whisper large-v3 word error rate; mouth cues by Rhubarb Lip Sync 1.14 (PocketSphinx with the line text)."},
            }
            if k % 50 == 0 or k == len(todo):
                print(f"[{k}/{len(todo)}] encoded", flush=True)
                save(INDEX, index)
    for e in manifest["entries"]:
        src = index["lines"].get(e.get("sameAudioAs") or "")
        if e.get("sameAudioAs") and src:
            index["lines"][e["id"]] = {**src, "id": e["id"], "revision": e.get("revision", 1), "ttsHash": e.get("ttsHash"), "sameAudioAs": e["sameAudioAs"]}
    known = {e["id"] for e in manifest["entries"]}
    for stale in [k for k in index["lines"] if k not in known]:
        rec = index["lines"].pop(stale)
        if not rec.get("sameAudioAs"):
            for old in (rec.get("file"), rec.get("cues")):
                if old and (OUT / old).exists():
                    (OUT / old).unlink()
    index["lines"] = dict(sorted(index["lines"].items()))
    save(INDEX, index)
    save(MASTERS / "qa-failed.json", failed)
    print(f"{len(index['lines'])} lines in {INDEX}; {len(failed)} failed QA -> {MASTERS / 'qa-failed.json'}")


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("synth")
    s.add_argument("--only", default="")
    s.add_argument("--packs", default="", help="only lines of these content packs (comma-separated)")
    s.add_argument("--takes", type=int, default=2)
    s.add_argument("--retake", action="store_true")
    f = sub.add_parser("finish")
    f.add_argument("--workers", type=int, default=4)
    f.add_argument("--accept-failed", action="store_true", help="keep the best take even when QA failed")
    a = ap.parse_args()
    {"synth": synth, "finish": finish}[a.cmd](a)


if __name__ == "__main__":
    main()
