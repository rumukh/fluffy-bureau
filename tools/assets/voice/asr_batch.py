"""Batch speech recognition for voice QA with the local faster-whisper large-v3 model.

Runs in the C:/AI/Whisper environment (faster-whisper + CUDA libraries) and reuses its model; it
does not modify that environment.

C:/AI/Whisper/.venv/Scripts/python.exe tools/assets/voice/asr_batch.py <jobs.json> <results.json> [--language en]

jobs.json: [{"id": "...", "wav": "path", "text": "expected words"}, ...]
results.json: {"<id>": {"heard": "...", "wer": 0.0, "avg_logprob": -0.2, "words": [[word, start, end, prob], ...]}}
Results already present for the same wav file are kept, so an interrupted run resumes.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

WHISPER = Path("C:/AI/Whisper")
os.environ.setdefault("HF_HUB_OFFLINE", "1")


def cuda_dlls() -> None:
    if os.name != "nt":
        return
    nvidia = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"
    dirs = [nvidia / p / "bin" for p in ("cublas", "cudnn")]
    for d in dirs:
        if d.is_dir():
            os.add_dll_directory(str(d))
    os.environ["PATH"] = os.pathsep.join(map(str, dirs)) + os.pathsep + os.environ["PATH"]


NUM = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten"}
# Whisper writes American spelling and abbreviations; the lines are British. Both sides are folded the same way.
SPELLING = {"cozy": "cosy", "cozier": "cosier", "coziest": "cosiest", "color": "colour", "colors": "colours", "colored": "coloured",
            "colorful": "colourful", "favorite": "favourite", "favorites": "favourites", "gray": "grey", "neighbor": "neighbour",
            "neighbors": "neighbours", "honor": "honour", "flavor": "flavour", "flavors": "flavours", "harbor": "harbour",
            "center": "centre", "theater": "theatre", "mom": "mum", "mommy": "mummy", "practice": "practise", "practiced": "practised",
            "practicing": "practising", "license": "licence", "traveling": "travelling", "traveled": "travelled", "jewelry": "jewellery",
            "pajamas": "pyjamas", "behavior": "behaviour", "humor": "humour", "rumor": "rumour", "armor": "armour", "savory": "savoury",
            "mustache": "moustache", "donut": "doughnut", "donuts": "doughnuts", "dr": "doctor", "mr": "mister", "mrs": "missus",
            "ok": "okay", "o'clock": "oclock"}


def canonical(w: str) -> str:
    w = SPELLING.get(w, w)
    return re.sub(r"iz(e|es|ed|ing|ation)$", r"is\1", w)


def words(text: str) -> list[str]:
    s = unicodedata.normalize("NFKD", text.lower()).replace("’", "'")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9' ]+", " ", s.replace("-", " "))
    out = []
    for w in s.split():
        w = w.strip("'")
        if not w:
            continue
        out.append(canonical(NUM.get(w, w)))
    return out


def wer(ref: list[str], hyp: list[str]) -> float:
    if not ref:
        return 0.0 if not hyp else 1.0
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r != h))
            prev, d[j] = d[j], cur
    return d[len(hyp)] / len(ref)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("jobs")
    ap.add_argument("results")
    ap.add_argument("--language", default="en")
    a = ap.parse_args()
    cuda_dlls()
    from faster_whisper import WhisperModel  # noqa: PLC0415

    jobs = json.loads(Path(a.jobs).read_text(encoding="utf-8"))
    out_path = Path(a.results)
    results = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
    todo = [j for j in jobs if results.get(j["id"], {}).get("wav") != j["wav"]]
    print(f"{len(todo)} of {len(jobs)} files to transcribe", flush=True)
    if not todo:
        return
    model = WhisperModel(str(WHISPER / "models" / "faster-whisper-large-v3"), device="cuda", compute_type="float16")
    for n, job in enumerate(todo, 1):
        segments, _ = model.transcribe(job["wav"], language=a.language, beam_size=5, word_timestamps=True,
                                       condition_on_previous_text=False, vad_filter=False)
        segs = list(segments)
        heard = " ".join(s.text.strip() for s in segs).strip()
        ws = [[w.word.strip(), round(w.start, 3), round(w.end, 3), round(w.probability, 3)] for s in segs for w in (s.words or [])]
        lp = [s.avg_logprob for s in segs]
        results[job["id"]] = {"wav": job["wav"], "heard": heard, "wer": round(wer(words(job["text"]), words(heard)), 4),
                              "avg_logprob": round(sum(lp) / len(lp), 3) if lp else None, "words": ws}
        if n % 25 == 0 or n == len(todo):
            out_path.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
            print(f"[{n}/{len(todo)}]", flush=True)


if __name__ == "__main__":
    main()
