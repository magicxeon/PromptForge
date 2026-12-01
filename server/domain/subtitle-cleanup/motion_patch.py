"""Build a small motion-aligned BGRA patch from two clean bookend frames."""
import math
import subprocess


def motion_patch(ffmpeg, input_flags, source, target, region, dimensions, video):
    left, top, width, height, start, end = region
    frame_width, frame_height, duration, rate = dimensions
    if video.get("r_frame_rate") != video.get("avg_frame_rate") or float(video.get("start_time", 0)) != 0:
        return None
    first = math.ceil(start * rate - 1e-6)
    stop = math.ceil(end * rate - 1e-6)
    if first < 1 or stop >= duration * rate or stop <= first:
        return None
    count = stop - first
    if (count < 3 or count > 180 or end - start > 3 or first < 1
            or (stop + 1) / rate > duration or float(video.get("start_time", 0)) != 0
            or video["avg_frame_rate"] != video["r_frame_rate"]):
        return None
    # Track visible material around the lettering. Bound decoded RAM and scratch.
    x, y = max(0, left - 56), max(0, top - 48)
    w = min(frame_width, left + width + 56) - x
    h = min(frame_height, top + height + 48) - y
    if (count + 2) * w * h > 8_000_000:
        return None
    try:
        import cv2 as cv
        import numpy as np
    except ImportError:
        return None
    cmd = [ffmpeg, "-v", "error", *input_flags, "-ss", f"{(first-1)/rate:.9f}",
           "-i", str(source), "-map", "0:v:0", "-vf", f"crop={w}:{h}:{x}:{y}",
           "-frames:v", str(count + 2), "-fps_mode", "passthrough", "-pix_fmt", "bgr24",
           "-f", "rawvideo", "pipe:1"]
    data = subprocess.run(cmd, capture_output=True, timeout=60)
    if data.returncode or len(data.stdout) != (count + 2) * w * h * 3:
        return None
    frames = np.frombuffer(data.stdout, np.uint8).reshape(-1, h, w, 3)
    crop = np.s_[top-y:top-y+height, left-x:left-x+width]
    gray = [cv.cvtColor(f, cv.COLOR_BGR2GRAY) for f in frames]
    clean_max = np.maximum(gray[0][crop], gray[-1][crop]).astype(np.int16)
    samples = np.stack([g[crop] for g in gray[1:-1:max(1, count // 15)]])
    typical = np.median(samples, axis=0)
    ink = (typical > 145) & (typical - clean_max > 52)
    if not 0.003 < ink.mean() < 0.55:
        return None
    mask = np.zeros((h, w), np.uint8)
    mask[crop] = ink * 255
    mask = cv.dilate(mask, cv.getStructuringElement(cv.MORPH_ELLIPSE, (11, 11)))
    valid = 255 - cv.dilate(mask, np.ones((7, 7), np.uint8))
    alpha = cv.GaussianBlur(mask, (0, 0), 1.5)[crop]

    def warp(current, donor, points):
        dest, status, _ = cv.calcOpticalFlowPyrLK(current, gray[donor], points, None)
        keep = status.ravel() == 1
        if keep.sum() < 6:
            return None
        matrix, inliers = cv.estimateAffinePartial2D(points[keep], dest[keep],
                                                     ransacReprojThreshold=1.5)
        if matrix is None or inliers.sum() < max(6, keep.sum() * 0.5):
            return None
        aligned = cv.warpAffine(frames[donor], matrix, (w, h),
                                flags=cv.INTER_CUBIC | cv.WARP_INVERSE_MAP,
                                borderMode=cv.BORDER_REPLICATE)
        delta = cv.absdiff(cv.cvtColor(aligned, cv.COLOR_BGR2GRAY), current)
        if cv.mean(delta, mask=valid)[0] > 12:
            return None
        return aligned[crop]

    with target.open("wb") as output:
        for i, current in enumerate(gray[1:-1], 1):
            if np.median(current[crop][ink].astype(float) - clean_max[ink]) < 15:
                output.write(np.zeros((height, width, 4), np.uint8).tobytes())
                continue
            points = cv.goodFeaturesToTrack(current, 300, .001, 3, mask=valid)
            if points is None or len(points) < 6:
                return None
            before, after = warp(current, 0, points), warp(current, -1, points)
            if before is None or after is None:
                return None
            t = i / (count + 1)
            t = t * t * (3 - 2 * t)
            texture = cv.addWeighted(before, 1 - t, after, t, 0)
            output.write(np.dstack((texture, alpha)).tobytes())
    return first / rate
