# Utilities · Subtitle Cleanup

The editor selects a local MP4, seeks to a subtitle, marks a tight rectangle on the displayed frame and selects a start and end time in seconds. Numeric coordinates provide a keyboard alternative. The default interval covers the full clip. The source file remains intact.

For bright burned-in subtitles, evaluate the mask on each frame. Prefer texture from a clean adjacent frame when the visible surroundings agree, and exclude the lettering itself from the background comparison. Keep spatial reconstruction as the fallback.

For short stationary captions over moving texture, use clean frames on both sides, align the texture to each frame and blend across time. Include partially faded strokes inside the selected interval. Fall back to the existing repair when clean references or reliable motion estimates are unavailable.

While selecting the repair region, show a 4× crosshair loupe on hover or touch drag. Sample the original frame at the selection pointer and position the loupe away from it. The submitted region stays in original frame coordinates.

The first release targets light burned-in captions. Repair only candidate glyphs inside the selected area and interval. Save a new MP4 with the original dimensions, timing and compatible audio. Show the original and result for inspection. Reconstruction of an occluded background is approximate. OCR, batch queues and HDR mastering are outside this first release.

Use the existing workspace menu on desktop and mobile. Start an owner-scoped local job with a bounded upload. Show measured processing progress, cancellation, recoverable connection errors and a download when the output is ready. The browser can resume checking its current job after navigation. Keep the upload stage distinct from frame progress. Access to status, cancellation and output requires the owner session.
