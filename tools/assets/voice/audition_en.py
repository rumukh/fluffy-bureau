"""English voice casting with the local VoxCPM2 model (tools/assets/voice/casting.en.json).

Every character gets several candidate voices, designed from the descriptions in casting.en.json
(VoxCPM2 voice design). Each candidate is then cloned on a second line with a delivery style, as
the production synthesis will be. Candidates are scored and the best distinct one per character
becomes its reference clip.

  1. python tools/assets/voice/audition_en.py generate [--only khvosts,watsony] [--seeds 2]
     (C:/AI/FluffyVoice environment, ~8 GB of GPU memory)
  2. C:/AI/Whisper/.venv/Scripts/python.exe tools/assets/voice/asr_batch.py <auditions>/asr-jobs.json <auditions>/asr.json
  3. python tools/assets/voice/audition_en.py features   (pitch, pace, voice class, speaker embeddings)
  4. python tools/assets/voice/audition_en.py select     (writes references into casting.en.json)

Scores: recognisable words (Whisper WER on both clips), the voice class the character needs (adult
man, adult woman or child, AudioSet AST), pitch inside the character's range, pace, and how well the
voice survives cloning (speaker-embedding similarity, WavLM x-vectors). References of different
characters must not sound alike: embedding similarity below MAX_SAME, or below SAME_ALWAYS with a
clear pitch gap.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

# VoxCPM2 compiles itself (torch.compile with CUDA graphs) when triton-windows is installed, which is
# several times faster than eager. torch 2.8 on Windows needs inductor's regular CUDA launcher: the
# static one overflows a 32-bit C long.
os.environ.setdefault("TORCHINDUCTOR_USE_STATIC_CUDA_LAUNCHER", "0")

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
CASTING = HERE / "casting.en.json"
MANIFEST = REPO / "packages/content/locales/en/voice-manifest.json"
ROOT = Path("F:/AI/GameAssets/fluffy-bureau/voice-en")
AUD = ROOT / "auditions"
MODEL_DIR = Path("C:/AI/FluffyVoice/models/VoxCPM2")
AST = "MIT/ast-finetuned-audioset-10-10-0.4593"
SV = "microsoft/wavlm-base-plus-sv"
MAX_SAME = 0.86  # WavLM x-vector similarity from which two voices may sound like one speaker…
SAME_ALWAYS = 0.93  # …and from which they do, whatever their pitch
PITCH_GAP = 0.35  # octaves (about 27 %): a pitch gap this wide keeps similar timbres apart
CLASSES = {"male": "Male speech, man speaking", "female": "Female speech, woman speaking", "child": "Child speech, kid speaking"}
PACE = {"slow": (1.6, 2.5), "calm": (1.9, 2.8), "normal": (2.2, 3.2), "fast": (2.8, 4.2)}


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def save(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def load_voxcpm():
    import torch  # noqa: PLC0415
    from voxcpm import VoxCPM  # noqa: PLC0415

    torch.backends.cuda.matmul.allow_tf32 = True
    return VoxCPM.from_pretrained(str(MODEL_DIR), load_denoiser=False, local_files_only=True)


def speak(model, text: str, seed: int, cfg: dict, **kw):
    import soundfile  # noqa: F401, PLC0415
    import torch  # noqa: PLC0415

    torch.manual_seed(seed)
    np.random.seed(seed % 2**32)
    wav = model.generate(text=text, cfg_value=cfg["cfg"], inference_timesteps=cfg["steps"], **kw)
    return np.asarray(wav, dtype=np.float32), model.tts_model.sample_rate


def generate(a) -> None:
    import soundfile as sf  # noqa: PLC0415

    casting = load(CASTING)
    eng = casting["engine"]
    only = set(filter(None, a.only.split(",")))
    model = load_voxcpm()
    manifest_path = AUD / "manifest.json"
    manifest = load(manifest_path) if manifest_path.exists() else {"candidates": []}
    done = {c["candidate"] for c in manifest["candidates"]}
    for spk, cfg in casting["speakers"].items():
        if only and spk not in only:
            continue
        line_a, line_b = cfg["audition"]
        style = casting["delivery"]["cheerful" if spk not in ("pukhlik", "mouse", "tyopa") else "shy"]
        for d, description in enumerate(cfg["design"]):
            for s in range(a.seeds):
                seed = 1000 * (d + 1) + 17 * s + 3
                cid = f"{spk}-d{d}-s{seed}"
                if cid in done:
                    continue
                out = AUD / spk
                out.mkdir(parents=True, exist_ok=True)
                wav, sr = speak(model, f"({description}){line_a}", seed, eng)
                design = out / f"{cid}.design.wav"
                sf.write(design, wav, sr)
                wav, sr = speak(model, f"({style}){line_b}" if style else line_b, seed + 1, eng, reference_wav_path=str(design))
                clone = out / f"{cid}.clone.wav"
                sf.write(clone, wav, sr)
                manifest["candidates"].append({"candidate": cid, "speaker": spk, "description": description, "seed": seed,
                                               "design": {"wav": str(design), "text": line_a},
                                               "clone": {"wav": str(clone), "text": line_b, "style": style}})
                save(manifest_path, manifest)
                print(f"{cid} ok", flush=True)
    jobs = [{"id": f"{c['candidate']}:{k}", "wav": c[k]["wav"], "text": c[k]["text"]} for c in manifest["candidates"] for k in ("design", "clone")]
    save(AUD / "asr-jobs.json", jobs)
    print(f"{len(manifest['candidates'])} candidates; next: asr_batch.py {AUD / 'asr-jobs.json'} {AUD / 'asr.json'}")


def speech_span(y: np.ndarray, sr: int) -> float:
    win = max(1, int(sr * 0.02))
    n = len(y) // win
    if n == 0:
        return 0.0
    rms = np.sqrt(np.mean(y[: n * win].reshape(n, win) ** 2, axis=1) + 1e-12)
    loud = np.nonzero(20 * np.log10(rms) > 20 * np.log10(rms.max() + 1e-9) - 35)[0]
    return 0.0 if not len(loud) else (loud[-1] - loud[0] + 1) * win / sr


def features(a) -> None:
    import librosa  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from transformers import AutoFeatureExtractor, ASTForAudioClassification, WavLMForXVector  # noqa: PLC0415

    manifest = load(AUD / "manifest.json")
    feats_path = AUD / "features.json"
    feats = load(feats_path) if feats_path.exists() else {}
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    ast_fx = AutoFeatureExtractor.from_pretrained(AST)
    ast = ASTForAudioClassification.from_pretrained(AST).to(dev).eval()
    labels = {k: ast.config.label2id[v] for k, v in CLASSES.items()}
    sv_fx = AutoFeatureExtractor.from_pretrained(SV)
    sv = WavLMForXVector.from_pretrained(SV).to(dev).eval()
    for c in manifest["candidates"]:
        for k in ("design", "clone"):
            key = f"{c['candidate']}:{k}"
            if key in feats and feats[key].get("wav") == c[k]["wav"]:
                continue
            y, sr = librosa.load(c[k]["wav"], sr=16000, mono=True)
            f0, voiced, _ = librosa.pyin(y, fmin=55, fmax=600, sr=sr, frame_length=1024)
            f0v = f0[voiced & ~np.isnan(f0)] if f0 is not None else np.array([])
            with torch.no_grad():
                x = ast_fx(y, sampling_rate=sr, return_tensors="pt").to(dev)
                probs = torch.sigmoid(ast(**x).logits)[0].cpu().numpy()
                e = sv_fx(y, sampling_rate=sr, return_tensors="pt").to(dev)
                emb = torch.nn.functional.normalize(sv(**e).embeddings, dim=-1)[0].cpu().numpy()
            span = speech_span(y, sr)
            n_words = len(c[k]["text"].split())
            feats[key] = {"wav": c[k]["wav"], "f0": float(np.median(f0v)) if len(f0v) else None,
                          "pace": round(n_words / span, 3) if span else None, "duration": round(len(y) / sr, 3),
                          "classes": {name: round(float(probs[i]), 4) for name, i in labels.items()},
                          "embedding": [round(float(v), 5) for v in emb]}
        save(feats_path, feats)
    print(f"features for {len(feats)} clips -> {feats_path}")


def cos(a: list[float], b: list[float]) -> float:
    return float(np.dot(np.asarray(a), np.asarray(b)))


def alike(similarity: float, f0a: float, f0b: float) -> bool:
    """Would two references sound like the same speaker?"""
    if similarity >= SAME_ALWAYS:
        return True
    if similarity < MAX_SAME:
        return False
    return not (f0a and f0b) or abs(float(np.log2(f0a / f0b))) < PITCH_GAP


def class_share(f: dict, kind: str) -> float:
    """How much of the clip's speaker-class evidence (man, woman, child) is the wanted class."""
    total = sum(f["classes"].values())
    return f["classes"][kind] / total if total > 1e-6 else 0.0


def score(c: dict, asr: dict, feats: dict, target: dict) -> tuple[float, dict]:
    d, k = feats[f"{c['candidate']}:design"], feats[f"{c['candidate']}:clone"]
    w = max(asr.get(f"{c['candidate']}:design", {}).get("wer", 1.0), asr.get(f"{c['candidate']}:clone", {}).get("wer", 1.0))
    p_class = (class_share(d, target["kind"]) + class_share(k, target["kind"])) / 2
    lo, hi = target["f0"]
    f0 = np.nanmean([x for x in (d["f0"], k["f0"]) if x]) if (d["f0"] or k["f0"]) else 0.0
    f0_pen = 0.0 if lo <= f0 <= hi else (lo - f0) / lo if f0 < lo else (f0 - hi) / hi
    plo, phi = PACE[target["pace"]]
    pace = d["pace"] or 0.0
    pace_pen = 0.0 if plo <= pace <= phi else (plo - pace) / plo if pace < plo else (pace - phi) / phi
    clone_sim = cos(d["embedding"], k["embedding"])
    total = -4.0 * w + 2.0 * p_class - 4.0 * f0_pen - 1.0 * pace_pen + 1.5 * clone_sim
    shares = {n: round((class_share(d, n) + class_share(k, n)) / 2, 3) for n in CLASSES}
    return total, {"wer": w, "class": round(p_class, 3), "shares": shares, "f0": round(float(f0), 1), "pace": pace,
                   "clone_sim": round(clone_sim, 3), "score": round(total, 3)}


def plausible(c: dict, kind: str) -> bool:
    """An adult role needs a voice heard as that sex (children's voices are too ambiguous to tell)."""
    s = c["shares"]
    return s["male"] > s["female"] if kind == "male" else s["female"] > s["male"] if kind == "female" else True


def cast(report: dict[str, list], feats: dict, weight: dict[str, float], kind: dict[str, str]) -> dict[str, dict] | None:
    """The set of references, one per character, with the highest total score (weighted by how much
    each character speaks) in which no two characters sound alike (exhaustive search with a score
    bound). None when no such set exists."""
    speakers = sorted(report, key=lambda spk: len(report[spk]))
    options = {spk: [c for c in report[spk] if c["wer"] <= 0.15 and plausible(c, kind[spk])] for spk in speakers}
    emb = {c["candidate"]: np.asarray(feats[f"{c['candidate']}:design"]["embedding"]) for opts in options.values() for c in opts}
    tops = [weight[spk] * max((c["score"] for c in options[spk]), default=float("-inf")) for spk in speakers]
    rest = [sum(tops[i:]) for i in range(len(speakers) + 1)]
    best: dict = {"total": float("-inf"), "pick": None}

    def search(i: int, pick: dict[str, dict], total: float) -> None:
        if total + rest[i] <= best["total"]:
            return
        if i == len(speakers):
            best["total"], best["pick"] = total, dict(pick)
            return
        spk = speakers[i]
        for c in options[spk]:  # best first
            if any(alike(float(emb[c["candidate"]] @ emb[o["candidate"]]), c["f0"], o["f0"]) for o in pick.values()):
                continue
            pick[spk] = c
            search(i + 1, pick, total + weight[spk] * c["score"])
            del pick[spk]

    search(0, {}, 0.0)
    if best["pick"] is None:
        return None
    chosen = {}
    for spk, c in best["pick"].items():
        others = [float(emb[c["candidate"]] @ emb[o["candidate"]]) for s, o in best["pick"].items() if s != spk]
        chosen[spk] = {**c, "nearest": round(max(others, default=0.0), 3)}
    return chosen


def select(a) -> None:
    casting = load(CASTING)
    manifest = load(AUD / "manifest.json")
    asr = load(AUD / "asr.json")
    feats = load(AUD / "features.json")
    report: dict[str, list] = {}
    for c in manifest["candidates"]:
        t = casting["speakers"][c["speaker"]]["target"]
        s, detail = score(c, asr, feats, t)
        report.setdefault(c["speaker"], []).append({**detail, "candidate": c["candidate"]})
    for lst in report.values():
        lst.sort(key=lambda x: -x["score"])
    # Characters who speak more weigh more (square root of their recorded lines).
    lines: dict[str, int] = {}
    if MANIFEST.exists():
        for e in load(MANIFEST)["entries"]:
            if not e.get("sameAudioAs"):
                lines[e["speaker"]] = lines.get(e["speaker"], 0) + 1
    weight = {spk: max(1, lines.get(spk, 1)) ** 0.5 for spk in report}
    chosen = cast(report, feats, weight, {spk: casting["speakers"][spk]["target"]["kind"] for spk in report})
    if chosen is None:
        raise SystemExit("no cast keeps every character distinct: audition more candidates (generate --only … --seeds N)")
    refs = ROOT / "references"
    refs.mkdir(parents=True, exist_ok=True)
    by_id = {c["candidate"]: c for c in manifest["candidates"]}
    for spk, pick in chosen.items():
        c = by_id[pick["candidate"]]
        dst = refs / f"{spk}.wav"
        shutil.copyfile(c["design"]["wav"], dst)
        casting["speakers"][spk]["reference"] = {
            "candidate": c["candidate"], "description": c["description"], "seed": c["seed"],
            "file": f"references/{spk}.wav", "text": c["design"]["text"], "sha256": sha(dst),
            "scores": {k: v for k, v in pick.items() if k not in ("candidate",)},
            "selectedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        print(f"{spk:9} {c['candidate']:22} {json.dumps({k: pick[k] for k in ('score', 'wer', 'class', 'f0', 'pace', 'clone_sim', 'nearest')})}")
    save(CASTING, casting)
    save(AUD / "selection.json", {"chosen": chosen, "ranking": report})


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("generate")
    g.add_argument("--only", default="")
    g.add_argument("--seeds", type=int, default=2)
    sub.add_parser("features")
    sub.add_parser("select")
    a = ap.parse_args()
    {"generate": generate, "features": features, "select": select}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
