# Utilities · Subtitle Cleanup

The editor selects a local MP4, seeks to a subtitle, marks a tight rectangle on the displayed frame and selects a start and end time in seconds. Numeric coordinates provide a keyboard alternative. The default interval covers the full clip. The source file remains intact.

For bright burned-in subtitles, detect candidate strokes separately in each selected frame and reconstruct them from the surroundings in that same frame. A person moving through the rectangle must keep their current position and colour. Do not paste texture from the beginning or end of the interval. Frames with an empty mask receive no repair. Use the same frame-local rule for the FFmpeg fallback. Check the repair against clean footage with a moving subject and synthetic lettering, including frames without lettering.

While selecting the repair region, show a 4× crosshair loupe on hover or touch drag. Sample the original frame at the selection pointer and position the loupe away from it. The submitted region stays in original frame coordinates.

The first release targets light burned-in captions. Repair only candidate glyphs inside the selected area and interval. Save a new MP4 with the original dimensions, timing and compatible audio. Show the original and result for inspection. Reconstruction of an occluded background is approximate. OCR, batch queues and HDR mastering are outside this first release.

Use the existing workspace menu on desktop and mobile. Start an owner-scoped local job with a bounded upload. Show measured processing progress, cancellation, recoverable connection errors and a download when the output is ready. The browser can resume checking its current job after navigation. Keep the upload stage distinct from frame progress. Access to status, cancellation and output requires the owner session.

## Multiple intervals and precision selection

1. Select a local MP4 once. Add, revisit or remove separate time intervals. Each retains its own rectangle. A new interval initially copies the selected rectangle. The editor provides numeric times and playhead shortcuts.
2. Submit all intervals together. Accept adjacent intervals, reject overlapping or invalid intervals before processing, and retain compatibility with single-interval requests. Produce one MP4 from the original with a single final video encode.
3. While dragging in any direction, show the same yellow selection edges inside the magnifier and on the source frame. A contrasting cursor identifies the exact pointer position. Keep numeric rectangle editing available.

The editor accepts up to 16 intervals per upload. Validation covered the route contract, a two-interval render from the sample MP4, the Web Next production build, and browser checks for the magnified edge, range controls and responsive widths of 390, 820 and 1440 pixels. Architecture map unchanged.

