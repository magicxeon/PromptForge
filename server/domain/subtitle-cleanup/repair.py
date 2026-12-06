"""Repair bright burned-in subtitle strokes within a user-selected region and time.

The worker accepts private input/output paths assigned by the server. Media is
decoded locally by FFmpeg. Its primary input supplies the output frame clock.
"""

import json
import math
import os
import re
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path


class CleanupError(Exception):
    pass


def emit(progress, stage):
    print(json.dumps({"progress": progress, "stage": stage}), flush=True)


# Force the standalone MOV/MP4 demuxer. Never follow external track references
# or let an uploaded file select a network-enabled or playlist demuxer.
INPUT_FLAGS = ["-protocol_whitelist", "file,pipe", "-f", "mov", "-enable_drefs", "0"]


def probe(path):
    result = subprocess.run(
        [os.getenv("FFPROBE_PATH") or "ffprobe", "-v", "error", *INPUT_FLAGS,
         "-show_streams", "-show_format", "-of", "json", str(path)],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, check=True,
    )
    return json.loads(result.stdout)


def read_media(metadata):
    streams = metadata["streams"]
    videos = [s for s in streams if s["codec_type"] == "video"]
    if not videos:
        raise CleanupError("cleanup_no_video")
    video = videos[0]
    if (len(videos) != 1 or video.get("disposition", {}).get("attached_pic")
            or video.get("pix_fmt") not in ("yuv420p", "yuvj420p")
            or video.get("color_transfer") in ("smpte2084", "arib-std-b67")
            or video.get("field_order") not in (None, "unknown", "progressive")):
        raise CleanupError("cleanup_unsupported_media")
    duration = float(metadata["format"]["duration"])
    width, height = video["width"], video["height"]
    rate = float(Fraction(video["avg_frame_rate"]))
    if (not 0 < duration <= 600 or not 0 < rate <= 120
            or width * height > 4096 * 2160 or max(width, height) > 4096
            or min(width, height) < 4 or width % 2 or height % 2 or len(streams) > 16):
        raise CleanupError("cleanup_resource_limit")
    for side in video.get("side_data_list", []):
        rotation = int(side.get("rotation", 0)) % 360
        if rotation not in (0, 90, 180, 270):
            raise CleanupError("cleanup_unsupported_media")
        if rotation in (90, 270):
            width, height = height, width
    return width, height, duration, rate


def read_region(plan, width, height, duration):
    try:
        x, y, w, h = (float(plan["region"][k]) for k in ("x", "y", "width", "height"))
        start, end = float(plan["startSeconds"]), float(plan["endSeconds"])
        if not all(math.isfinite(v) for v in (x, y, w, h, start, end)):
            raise ValueError()
        if not (0 <= x < 1 and 0 <= y < 1 and w > 0 and h > 0
                and x + w <= 1.000001 and y + h <= 1.000001
                and 0 <= start < end <= duration + 0.05 and start < duration):
            raise ValueError()
    except (TypeError, KeyError, ValueError) as exc:
        raise CleanupError("cleanup_invalid_plan") from exc
    # Align ROI edges to the source's 4:2:0 chroma sample grid.
    left, top = 2 * math.floor(x * width / 2), 2 * math.floor(y * height / 2)
    right = min(width, 2 * math.ceil((x + w) * width / 2))
    bottom = min(height, 2 * math.ceil((y + h) * height / 2))
    if min(right - left, bottom - top) < 8:
        raise CleanupError("cleanup_invalid_plan")
    return left, top, right - left, bottom - top, start, min(end, duration)


def repair_graph(region, base, output, prefix):
    left, top, width, height, start, end = region
    crop = f"crop={width}:{height}:{left}:{top}"
    radius = max(2, min(7, min(width, height) // 5))
    spatial = f"median=radius={radius}:percentile=0.38"
    # A local contrast test prevents large light-coloured surfaces from
    # becoming a solid repair area. Dilate a few pixels for antialias/outline.
    graph = [
        f"[0:v:0]trim=start={start:.6f}:end={end:.6f},{crop},split[roi][masksrc]",
        "[masksrc]extractplanes=y,split[ink][surround]",
        f"[surround]gblur=sigma={radius}[blur]",
        "[ink][blur]blend=all_expr='if(gt(A,145)*gt(A-B,18),255,0)',"
        "dilation,dilation,dilation,split[core][strokes]",
        "[core]gblur=sigma=3,lut=y='min(255,3*val)'[alpha]",
        "[strokes]negate,split[weight][clean]",
        "[roi]split[color][luma]",
        f"[color]{spatial},extractplanes=u+v[u][v]",
        "[luma]extractplanes=y[y]",
        "[y][clean]blend=all_expr='A*B/255',gblur=sigma=7[num]",
        "[weight]gblur=sigma=7[den]",
        "[num][den]blend=all_expr='clip(255*A/max(1,B),0,255)'[fill]",
        "[fill][u][v]mergeplanes=0x001020:yuv420p[spatial]",
    ]
    graph.append("[spatial][alpha]alphamerge[patch]")
    local = re.sub(r"\[([a-z]+\d*)\]", lambda m: f"[{prefix}{m[1]}]", ";".join(graph))
    return (f"{local};[{base}][{prefix}patch]overlay=x={left}:y={top}:eof_action=pass:repeatlast=0:"
            f"enable='gte(t,{start:.6f})*lt(t,{end:.6f})'[{output}]")


def render(source, target, plan):
    emit(0, "inspecting")
    metadata = probe(source)
    width, height, duration, rate = read_media(metadata)
    regions = [read_region(item, width, height, duration) for item in plan.get("segments", [plan])]
    args = [os.getenv("FFMPEG_PATH") or "ffmpeg", "-nostdin", "-hide_banner", "-v", "error",
            "-filter_complex_threads", "2", *INPUT_FLAGS, "-threads", "2", "-i", str(source)]
    from motion_patch import motion_patch
    video = next(s for s in metadata["streams"] if s["codec_type"] == "video")
    graphs = []
    base, next_input = "0:v:0", 1
    for i, region in enumerate(regions):
        left, top, w, h, start, end = region
        output = f"stage{i}"
        patch_path = target.with_suffix(f".{i}.bgra")
        stamp = motion_patch(args[0], INPUT_FLAGS, source, patch_path, region,
                             (width, height, duration, rate), video)
        if stamp is None:
            graphs.append(repair_graph(region, base, output, f"r{i}_"))
        else:
            args.extend(["-f", "rawvideo", "-pixel_format", "bgra", "-video_size", f"{w}x{h}",
                         "-framerate", video["avg_frame_rate"], "-i", str(patch_path)])
            graphs.append(f"[{next_input}:v]setpts=PTS+{round(stamp * rate)}[patch{i}];"
                          f"[{base}][patch{i}]overlay={left}:{top}:eof_action=pass:repeatlast=0:"
                          f"enable='gte(t,{start:.9f})*lt(t,{end:.9f})'[{output}]")
            next_input += 1
        base = output
        emit(int(20 * (i+1)/len(regions)), "repairing")
    graph_file = target.with_suffix(".ffgraph")
    graph_file.write_text(";".join(graphs), encoding="ascii")
    args.extend(["-/filter_complex", str(graph_file), "-map", f"[{base}]",
                 "-map", "0:a?", "-map", "0:s?", "-c:v", "libx264", "-preset", "fast",
                 "-crf", "14", "-threads", "4", "-c:a", "copy", "-c:s", "copy",
                 "-fps_mode", "passthrough", "-enc_time_base", "demux",
                 "-map_metadata", "0", "-movflags", "+faststart", "-progress", "pipe:1",
                 "-nostats", "-fs", str(256 * 1024 * 1024), "-f", "mp4", "-n", str(target)])
    previous = 20
    emit(previous, "repairing")
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True) as proc:
        for line in proc.stdout:
            key, _, value = line.strip().partition("=")
            if key == "out_time_us" and value.lstrip("-").isdigit():
                progress = min(98, 20 + int(78 * int(value) / (duration * 1_000_000)))
                if progress > previous:
                    previous = progress
                    emit(progress, "repairing")
        if proc.wait() != 0:
            raise CleanupError("cleanup_processing_failed")
    emit(99, "verifying")
    if target.stat().st_size >= 256 * 1024 * 1024:
        raise CleanupError("cleanup_resource_limit")
    output_metadata = probe(target)
    result = read_media(output_metadata)
    if (result[:2] != (width, height) or abs(result[2] - duration) > max(0.05, 1 / rate)
            or [s["codec_name"] for s in metadata["streams"] if s["codec_type"] == "audio"]
            != [s["codec_name"] for s in output_metadata["streams"] if s["codec_type"] == "audio"]):
        raise CleanupError("cleanup_processing_failed")


def main():
    source, output = (Path(arg).resolve() for arg in sys.argv[1:3])
    if output.exists():
        raise CleanupError("cleanup_processing_failed")
    with tempfile.TemporaryDirectory(dir=output.parent) as scratch:
        temp = Path(scratch) / "cleaned.mp4"
        render(source, temp, json.loads(sys.argv[3]))
        os.replace(temp, output)
    emit(100, "done")


if __name__ == "__main__":
    try:
        main()
    except (CleanupError, FileNotFoundError, subprocess.SubprocessError, ValueError,
            KeyError, OSError, ZeroDivisionError) as error:
        code = str(error) if isinstance(error, CleanupError) else (
            "cleanup_tools_unavailable" if isinstance(error, FileNotFoundError) else "cleanup_processing_failed")
        print(json.dumps({"errorCode": code}), file=sys.stderr)
        sys.exit(1)
