"""Repair bright burned-in subtitle strokes within a user-selected region and time.

The worker accepts private input/output paths assigned by the server. Media is
decoded locally by FFmpeg. Its primary input supplies the output frame clock.
"""

import json
import math
import os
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


def repair_graph(region, donor_count):
    left, top, width, height, start, end = region
    crop = f"crop={width}:{height}:{left}:{top}"
    radius = max(2, min(7, min(width, height) // 5))
    spatial = f"median=radius={radius}:percentile=0.38"
    # A local contrast test prevents large light-coloured surfaces from
    # becoming a solid repair area. Dilate a few pixels for antialias/outline.
    graph = [
        "[0:v:0]split[base][input]",
        f"[input]trim=start={start:.6f}:end={end:.6f},{crop},split[roi][masksrc]",
        "[masksrc]extractplanes=y,split[ink][surround]",
        f"[surround]gblur=sigma={radius}[blur]",
        "[ink][blur]blend=all_expr='if(gt(A,145)*gt(A-B,18),255,0)',"
        "dilation,dilation,dilation,split[alpha][strokes]",
        "[strokes]negate,split[weight][clean]",
        "[roi]split[color][luma]",
        f"[color]{spatial},extractplanes=u+v[u][v]",
        "[luma]extractplanes=y[y]",
        "[y][clean]blend=all_expr='A*B/255',gblur=sigma=7[num]",
        "[weight]gblur=sigma=7[den]",
        "[num][den]blend=all_expr='clip(255*A/max(1,B),0,255)'[fill]",
        "[fill][u][v]mergeplanes=0x001020:yuv420p[spatial]",
    ]
    candidate = "spatial"
    for index in range(1, donor_count + 1):
        # A frozen donor is eligible only where its local neighbourhood agrees
        # with the reconstructed background. Moving objects and cuts generally
        # fail that test and retain the spatial fill.
        graph.extend([
            f"[{index}:v:0]trim=end_frame=1,setpts=0,{crop},split[d{index}][cmp{index}]",
            f"[{candidate}]split[base{index}][estimate{index}]",
            f"[estimate{index}][cmp{index}]blend=all_mode=difference,extractplanes=y,"
            "boxblur=3:1,lut=y='if(lt(val,7),255,0)',"
            f"scale=in_range=full:out_range=full,format=yuv420p[match{index}]",
            f"[base{index}][d{index}][match{index}]maskedmerge=planes=1[out{index}]",
        ])
        candidate = f"out{index}"
    graph.extend([
        f"[{candidate}][alpha]alphamerge[patch]",
        f"[base][patch]overlay=x={left}:y={top}:eof_action=pass:repeatlast=0:"
        f"enable='gte(t,{start:.6f})*lt(t,{end:.6f})'[video]",
    ])
    return ";".join(graph)


def render(source, target, plan):
    emit(0, "inspecting")
    metadata = probe(source)
    width, height, duration, rate = read_media(metadata)
    region = read_region(plan, width, height, duration)
    start, end = region[-2:]
    donors = []
    offset = max(0.10, 2 / rate)
    if start >= offset:
        donors.append(start - offset)
    if end + offset < duration - 1 / rate:
        donors.append(end + offset)
    args = [os.getenv("FFMPEG_PATH") or "ffmpeg", "-nostdin", "-hide_banner", "-v", "error",
            "-filter_complex_threads", "2", *INPUT_FLAGS, "-threads", "2", "-i", str(source)]
    for time in donors:
        args.extend([*INPUT_FLAGS, "-ss", f"{time:.6f}", "-threads", "1", "-i", str(source)])
    args.extend(["-filter_complex", repair_graph(region, len(donors)), "-map", "[video]",
                 "-map", "0:a?", "-map", "0:s?", "-c:v", "libx264", "-preset", "fast",
                 "-crf", "14", "-threads", "4", "-c:a", "copy", "-c:s", "copy",
                 "-fps_mode", "passthrough", "-enc_time_base", "demux",
                 "-map_metadata", "0", "-movflags", "+faststart", "-progress", "pipe:1",
                 "-nostats", "-fs", str(256 * 1024 * 1024), "-f", "mp4", "-n", str(target)])
    previous = 1
    emit(previous, "repairing")
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True) as proc:
        for line in proc.stdout:
            key, _, value = line.strip().partition("=")
            if key == "out_time_us" and value.lstrip("-").isdigit():
                progress = max(1, min(98, int(98 * int(value) / (duration * 1_000_000))))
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
