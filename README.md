# 254 Face Detection Lab - AI

Built by MITHAIGHAR TOUFIQ

## What it is

A hands-on lab for classical, color-based face detection. Load a built-in sample scene, upload a photo, draw skin-colored shapes, or take a local camera snapshot, then run the detector and inspect the boxes, the skin mask and the numbers behind the decision.

Honest limits: this is a heuristic lab, not real ML face detection and not face recognition. It never identifies who a person is. It only finds clusters of skin-colored pixels whose size and shape could plausibly be a face. Wood, sand, orange walls and hands will fool it; faces in shadow, profile views and unusual lighting will be missed. The tricky sample scene demonstrates false positives on purpose.

Privacy: everything runs locally in the browser. Photos and camera frames are drawn to a canvas on the page only. Nothing is uploaded, stored or sent anywhere. History keeps only detection counts and settings.

## Features

- Five built-in sample scenes drawn with code: one face, two faces, three faces, a no-face landscape, and a tricky wood-and-orange scene that triggers false positives
- Photo upload with validation (image type only, 8 MB maximum)
- Drawing tools with six skin-tone swatches plus a custom color, brush size, mouse and touch support
- Optional camera via getUserMedia, started only by button press, with graceful handling when permission is denied or no camera exists, snapshot-to-canvas and a stop button that releases the camera
- Skin-tone detection using classic RGB and YCbCr color rules, with an adjustable sensitivity slider
- Connected-component region grouping on a downsampled grid, with size, fill-ratio and aspect-ratio shape filters and an adjustable minimum region size
- Bounding boxes with labels on an overlay canvas, optional skin-mask overlay, per-region table (position, size, fill), skin-cell percentage and rejected-region count
- Detection history in localStorage (counts and settings only, never images)
- Fully offline: open index.html from disk, no CDN, no fonts, no external images, no network. Note that browsers usually require a secure context for camera access, so on plain file:// the camera may be unavailable while every other feature works.

## How to run

Open `index.html` in any modern browser. No server or install step is needed. Quick test: load "Two faces" and run detection, then load "Tricky: wood and orange" and watch the same detector hallucinate.

## How the algorithm works

1. Skin-color test: each sampled pixel must pass either an RGB rule (red channel strongest, enough channel spread, red clearly above green and blue) or a YCbCr rule (color-difference values inside the band where skin tones cluster). The sensitivity slider widens or narrows both rules.
2. Downsampling: the image is reduced to a grid of at most about 160 by 120 cells for speed.
3. Connected components: neighbouring skin cells are flood-filled into regions.
4. Shape filter: regions survive only if they meet the minimum cell count, fill at least 35 percent of their bounding box, and have a width-to-height ratio between 0.4 and 1.9.
5. Surviving regions are reported as face-like boxes. Real detectors instead learn face structure (eyes, nose, mouth patterns at many scales), which is why they do not fire on wooden tables.

## Files

- `index.html` - page structure and inline SVG logo
- `style.css` - light blue-grey and coral lab design, responsive, stacked overlay canvas
- `script.js` - skin-tone rules, region detection, sample scenes, drawing, camera and UI wiring
- `README.md` - this file

Built by MITHAIGHAR TOUFIQ
