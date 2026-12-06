"""Prepare transparent, independently inpainted subtitle patches for short CFR intervals."""
import math
import subprocess


def motion_patch(ffmpeg, input_flags, source, target, region, dimensions, video):
    left, top, width, height, start, end = region
    frame_width, frame_height, _, rate = dimensions
    if video.get("r_frame_rate") != video.get("avg_frame_rate") or float(video.get("start_time", 0)) != 0:
        return None
    first = math.ceil(start * rate - 1e-6)
    stop = math.ceil(end * rate - 1e-6)
    count = stop - first
    # Include context outside a tight selection, but only output the selected rectangle.
    x, y = max(0, left - 16), max(0, top - 16)
    w = min(frame_width, left + width + 16) - x
    h = min(frame_height, top + height + 16) - y
    if count < 1 or count > 180 or count * w * h > 8_000_000:
        return None
    try:
        import cv2 as cv
        import numpy as np
    except ImportError:
        return None
    cmd = [ffmpeg, "-v", "error", *input_flags, "-ss", f"{first/rate:.9f}",
           "-i", str(source), "-map", "0:v:0", "-vf", f"crop={w}:{h}:{x}:{y}",
           "-frames:v", str(count), "-fps_mode", "passthrough", "-pix_fmt", "bgr24",
           "-f", "rawvideo", "pipe:1"]
    data = subprocess.run(cmd, capture_output=True, timeout=60)
    if data.returncode or len(data.stdout) != count * w * h * 3:
        return None
    crop = np.s_[top-y:top-y+height, left-x:left-x+width]
    radius = max(2, min(6, round(height / 16)))
    kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, (radius * 2 + 1,) * 2)
    edge = cv.getStructuringElement(cv.MORPH_ELLIPSE, (5, 5))
    with target.open("wb") as output:
        for frame in np.frombuffer(data.stdout, np.uint8).reshape(count, h, w, 3):
            gray = cv.cvtColor(frame, cv.COLOR_BGR2GRAY)
            strokes = cv.morphologyEx(gray, cv.MORPH_TOPHAT, kernel)
            # Light, locally contrasting strokes. Leave saturated foreground and broad highlights alone.
            mask = np.zeros((h, w), np.uint8)
            mask[crop] = ((gray[crop] > 140) & (strokes[crop] > 18)
                          & (np.ptp(frame[crop], axis=2) < 64)) * 255
            mask = cv.dilate(mask, edge)
            repaired = cv.inpaint(frame, mask, 3, cv.INPAINT_TELEA) if mask.any() else frame
            output.write(np.dstack((repaired[crop], mask[crop])).tobytes())
    return first / rate
