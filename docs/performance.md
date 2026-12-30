# How much it can handle

`pnpm load-test` runs the real server image in Docker with the free plan's 512 MB of memory, sends it a fixed mix of JPEG, PNG, WebP and AVIF work, and checks that no image is lost and every credit adds up. Results for a burst of images, as the median of three runs on an Apple M4 laptop:

| Processor                      | Version | Images a minute | Typical time to convert one | Peak memory |
| ------------------------------ | ------- | --------------- | --------------------------- | ----------- |
| 1 CPU                          | Before  | 459             | 117 ms                      | 209 MB      |
| 1 CPU                          | After   | **591**         | **75 ms**                   | 211 MB      |
| 0.1 CPU, like the free hosting | Before  | 15              | 3.9 s                       | 175 MB      |
| 0.1 CPU, like the free hosting | After   | **17**          | **2.5 s**                   | 172 MB      |

- **The bottleneck was the processor,** at 100% during a burst. Most of it went into writing WebP files.
- **The fix:** a lower WebP effort setting. Files are 1 to 6% larger, and structural similarity (SSIM) to the original changes by less than 0.004.
- **What didn't help:** converting two images at once was about 12% slower, because one image already keeps the processor busy. The worker still handles one at a time.
- **Samples are shared:** the playground sends the same `Idempotency-Key` for the same sample, settings and day, so the server converts each one once and then reuses the result. The page says when it does, and offers to convert it live.
- **These are laptop numbers,** with the database and storage on the same machine. The live server also waits for the network. Its own times are on the [Status page](https://image-api-playground.vercel.app/status).
