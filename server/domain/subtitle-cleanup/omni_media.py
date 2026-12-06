"""Prepare muted, tightly framed edit inputs and apply returned patches locally."""

import json
import math
import os
import subprocess
import sys
from pathlib import Path

from repair import CleanupError, INPUT_FLAGS, probe, read_media, read_region


def ffmpeg(args):
    subprocess.run([os.getenv("FFMPEG_PATH") or "ffmpeg", "-nostdin", "-hide_banner",
                    "-v", "error", "-threads", "2", "-filter_threads", "2",
                    "-filter_complex_threads", "2", *args], check=True, timeout=900,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def placement(region, width, height):
    x, y, w, h = region[:4]
    # Keep local context around the lettering. Send a silent crop, padded to a
    # supported provider aspect ratio. Store the inverse for the final overlay.
    dx, dy = max(8, 2 * math.ceil(w / 4)), max(8, 2 * math.ceil(h / 2))
    cx, cy = max(x - dx, 0), max(y - dy, 0)
    cw, ch = min(width, x + w + dx) - cx, min(height, y + h + dy) - cy
    scale = min(1280 / cw, 720 / ch)
    sw, sh = max(2, 2 * math.floor(cw * scale / 2)), max(2, 2 * math.floor(ch * scale / 2))
    px, py = 2 * ((1280 - sw) // 4), 2 * ((720 - sh) // 4)
    return cx, cy, cw, ch, sw, sh, px, py


def prepare(folder, plan):
    source = folder / "input.mp4"
    width, height, duration, _ = read_media(probe(source))
    manifest = []
    for i, selection in enumerate(plan["segments"]):
        region = read_region(selection, width, height, duration)
        x, y, w, h, start, end = region
        seconds = max(3, math.ceil(selection["endSeconds"] - selection["startSeconds"] - 1e-8))
        if seconds > 10:
            raise CleanupError("cleanup_ai_range_too_long")
        geometry = placement(region, width, height)
        cx, cy, cw, ch, sw, sh, px, py = geometry
        filters = (f"trim=start={start:.9f}:end={end:.9f},setpts=PTS-STARTPTS,"
                   f"crop={cw}:{ch}:{cx}:{cy},scale={sw}:{sh},pad=1280:720:{px}:{py},"
                   f"setsar=1,fps=24,tpad=stop_mode=clone:stop_duration={seconds}")
        clip = folder / f"clip-{i}.mp4"
        ffmpeg([*INPUT_FLAGS, "-i", str(source), "-map", "0:v:0", "-an", "-sn", "-dn",
                "-map_metadata", "-1", "-map_chapters", "-1", "-vf", filters, "-t", str(seconds),
                "-c:v", "libx264", "-preset", "fast", "-threads", "2", "-pix_fmt", "yuv420p",
                "-crf", "18", "-movflags", "+faststart", "-n", str(clip)])
        if clip.stat().st_size > 12 * 1024 * 1024:
            raise CleanupError("cleanup_resource_limit")
        if abs(read_media(probe(clip))[2] - seconds) > 0.05:
            raise CleanupError("cleanup_invalid_plan")
        manifest.append({"sourceRegion": region, "geometry": geometry, "durationSeconds": seconds,
                         "region": {"x": (px + (x - cx) * sw / cw) / 1280,
                                    "y": (py + (y - cy) * sh / ch) / 720,
                                    "width": w * sw / cw / 1280, "height": h * sh / ch / 720}})
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="ascii")


def compose(folder):
    source, output = folder / "input.mp4", folder / "output.mp4"
    original = probe(source)
    width, height, duration, fps = read_media(original)
    segments = json.loads((folder / "manifest.json").read_text(encoding="ascii"))
    inputs = [*INPUT_FLAGS, "-i", str(source)]
    graph = []
    base = "0:v:0"
    for i, chunk in enumerate(segments):
        edited = folder / f"edited-{i}.mp4"
        edited_metadata = probe(edited)
        vw, vh, _, edit_fps = read_media(edited_metadata)
        output_stream = next(s for s in edited_metadata["streams"] if s["codec_type"] == "video")
        video_duration = float(output_stream["duration"])
        if abs(vw / vh - 16 / 9) > 0.01 or abs(video_duration - chunk["durationSeconds"]) > max(.08, 1 / edit_fps):
            raise CleanupError("cleanup_ai_output_mismatch")
        x, y, w, h, start, end = chunk["sourceRegion"]
        cx, cy, cw, ch, sw, sh, px, py = chunk["geometry"]
        inputs.extend([*INPUT_FLAGS, "-threads", "2", "-i", str(edited)])
        graph.append(f"[{i + 1}:v:0]setpts=PTS-STARTPTS,scale=1280:720,crop={sw}:{sh}:{px}:{py},"
                     f"scale={cw}:{ch},crop={w}:{h}:{x-cx}:{y-cy},setsar=1,"
                     f"settb=AVTB,setpts=PTS+{start:.9f}/TB[p{i}]")
        graph.append(f"[{base}][p{i}]overlay={x}:{y}:eof_action=pass:repeatlast=0:"
                     f"enable='gte(t,{start:.9f})*lt(t,{end:.9f})'[r{i}]")
        base = f"r{i}"
    ffmpeg([*inputs, "-filter_complex", ";".join(graph), "-map", f"[{base}]", "-map", "0:a?",
            "-map", "0:s?", "-c:v", "libx264", "-preset", "fast", "-threads", "2",
            "-crf", "14", "-c:a", "copy", "-c:s", "copy", "-fps_mode", "passthrough",
            "-enc_time_base", "demux", "-movflags", "+faststart", "-fs", str(256 * 1024 * 1024),
            "-n", str(output)])
    result = probe(output)
    actual = read_media(result)
    audio = lambda m: [s["codec_name"] for s in m["streams"] if s["codec_type"] == "audio"]
    if (actual[:2] != (width, height) or abs(duration - actual[2]) > max(0.05, 1 / fps)
            or audio(original) != audio(result) or output.stat().st_size >= 256 * 1024 * 1024):
        raise CleanupError("cleanup_processing_failed")


if __name__ == "__main__":
    try:
        stage, directory, raw = sys.argv[1:]
        if stage == "prepare":
            prepare(Path(directory), json.loads(raw))
        elif stage == "compose":
            compose(Path(directory))
        else:
            raise CleanupError("cleanup_invalid_plan")
    except (CleanupError, OSError, subprocess.SubprocessError, ValueError, KeyError, ZeroDivisionError) as exc:
        print(str(exc) if isinstance(exc, CleanupError) else "cleanup_processing_failed", file=sys.stderr)
        sys.exit(1)
