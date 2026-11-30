"""Put translated lettering into an art master: take the lettering block from a local image edit
of the master (WanGP, see docs/content/i18n/EN.md) and keep every other pixel and the alpha of the
original, so the cut-out edges and decorations stay exactly as they were.

python tools/assets/art/letter_swap.py <master> <edit> <out> --box x0,y0,x1,y1 --tool "..." --licence "..." [--prompt file]

Writes <out> (RGBA, same size as the master) and <out>.json with the provenance that
tools/assets/build.py reads (operation "local-edit").
"""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

MASTERS = Path("F:/AI/GameAssets/fluffy-bureau")
REPO = Path(__file__).resolve().parents[3]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("master")
    ap.add_argument("edit")
    ap.add_argument("out")
    ap.add_argument("--box", required=True, help="x0,y0,x1,y1: the lettering block; nothing outside it changes")
    ap.add_argument("--tool", required=True)
    ap.add_argument("--licence", required=True)
    ap.add_argument("--prompt", default="")
    ap.add_argument("--notes", default="")
    a = ap.parse_args()
    master, edit_path, out = Path(a.master), Path(a.edit), Path(a.out)
    orig = Image.open(master).convert("RGBA")
    edit = Image.open(edit_path).convert("RGB")
    if edit.size != orig.size:
        raise SystemExit(f"edit {edit.size} must match master {orig.size}")
    rgba = np.asarray(orig)
    alpha = rgba[..., 3]
    rgb = rgba[..., :3].astype(np.float32)
    white = rgb * (alpha[..., None] / 255.0) + 255.0 * (1 - alpha[..., None] / 255.0)
    new = np.asarray(edit).astype(np.float32)
    x0, y0, x1, y1 = (int(v) for v in a.box.split(","))
    zone = np.zeros(alpha.shape, bool)
    zone[y0:y1, x0:x1] = True
    # Pixels the edit really changed (old and new letters), grown and feathered, inside the block only.
    changed = (np.abs(new - white).max(axis=2) > 48) & zone
    soft = Image.fromarray((changed * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25)).filter(ImageFilter.GaussianBlur(7))
    mask = (np.asarray(soft).astype(np.float32) / 255.0 * zone)[..., None]
    mixed = (rgb * (1 - mask) + new * mask).round().clip(0, 255).astype(np.uint8)
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.dstack([mixed, alpha]), "RGBA").save(out)
    prompt = Path(a.prompt) if a.prompt else None
    record = {
        "operation": "local-edit",
        "base": master.resolve().relative_to(MASTERS.resolve()).as_posix(),
        "tool": a.tool,
        "licence": a.licence,
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "edit": {"file": edit_path.name, "sha256": hashlib.sha256(edit_path.read_bytes()).hexdigest(), "box": [x0, y0, x1, y1]},
        "notes": a.notes,
    }
    if prompt:
        rel = prompt.resolve().relative_to(REPO).as_posix() if prompt.resolve().is_relative_to(REPO) else prompt.name
        record["prompt"] = {"file": rel, "sha256": hashlib.sha256(prompt.read_bytes()).hexdigest()}
    out.with_suffix(".json").write_text(json.dumps(record, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{out} ({orig.size[0]}x{orig.size[1]}), {float((mask > 0.5).mean()) * 100:.1f}% from the edit")


if __name__ == "__main__":
    main()
