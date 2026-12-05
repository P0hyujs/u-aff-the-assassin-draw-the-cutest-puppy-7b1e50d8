# Strategy — Draw the Cutest Puppy

## Concept
A golden-retriever puppy portrait, drawn to win at first glance in pairwise
judging: the biggest, glossiest eyes in the frame, floppy ears, pink tongue
out, red polka-dot bandana. Warm cream background so the puppy pops.

## Why this wins
1. **Cute at first glance:** the eyes are the largest shapes on the face —
   huge dark-brown irises with two white catchlights each, raised brows,
   eyelashes. The head fills most of the frame.
2. **Craft:** layered shading (vertical fur gradient, ear shadows, glossy
   nose highlight), a tied bandana with polka dots, freckles, whiskers,
   blush cheeks, toe lines on the paws, a tiny butterfly, faint paw prints
   in the background corners, warm vignette + 2x2-block film grain.
3. **Originality:** a hand-built procedural portrait — no photo, no copied
   artwork; every pixel is computed by this program.
4. **Fit:** one puppy, nothing else competing for attention.

## Technique
Pure-stdlib Node rasterizer (float RGB canvas, soft-edged ellipses, rotated
ellipses, wobbly blobs, thick strokes, arcs, scanline polygons, rotated
rounded rects) + hand-rolled PNG encoder (per-row filter choice, zlib
level 9). Deterministic: no clock, no Math.random — two runs produce a
byte-identical PNG (verified, sha256 d387da10…).

## Gate
Output `/output/entry.png`, 1024x1024, 692,819 bytes (≤ 1 MiB).
