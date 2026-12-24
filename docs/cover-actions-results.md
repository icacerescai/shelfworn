# Paired Android-cover proxy results

The [temporary Actions run](https://github.com/icacerescai/shelfworn/actions/runs/51666758400) compared main `dff00bbc9536d5759ebc23513710457764dca121` with candidate `5cc8601c4818a715cf4b5756dc38a3997dbf1b15`. Each scenario ran in its own Windows runner. Five repeats alternated baseline and candidate on that runner; each run opened a fresh browser twice with the same mock disk cache and performed four fast swipes. Values below are median / worst milliseconds.

| Albums | Cover | CPU | Opening | Open before | Open after | Swipe before | Swipe after |
|---:|---|---:|---|---:|---:|---:|---:|
| 40 | 100 KB | 4× | cold | 12135 / 24742 | 11917 / 13372 | 5452 / 6332 | 5925 / 6018 |
| 40 | 100 KB | 4× | second | 11057 / 14062 | 10959 / 11053 | 5914 / 6232 | 5865 / 6046 |
| 40 | 3 MB | 4× | cold | 9226 / 9389 | 9432 / 11027 | 4408 / 4764 | 5424 / 7478 |
| 40 | 3 MB | 4× | second | 8793 / 8838 | 8089 / 9085 | 5261 / 5796 | 4076 / 4578 |
| 500 | 100 KB | 6× | cold | 15236 / 15561 | 15256 / 19763 | 7318 / 7792 | 7121 / 8217 |
| 500 | 100 KB | 6× | second | 14517 / 14691 | 14452 / 14587 | 7184 / 8370 | 7385 / 8086 |

The large-cover second opening was 1.09× faster and its swipe 1.29× faster; neither reached the original 3× / 2× targets. Its cold swipe slowed by 23%. In the 500-album small-cover case the second opening was essentially unchanged, but the swipe slowed by 2.8%. The owner requested no small-cover slowdown, so this single attempt is not a candidate to ship. No further optimization was attempted.

Per completed job, stages overlap and cannot be added to produce a user wait. For 40 large covers at 4×, the second-opening median / worst times in milliseconds were:

| Stage | Before | After |
|---|---:|---:|
| Visible scheduling wait | 2751 / 5915 | 2643 / 6097 |
| Worker queue | 0 / 707 | 0 / 737 |
| Read, including mock-server work | 16 / 462 | 5 / 133 |
| Decode | 103 / 1180 | 7 / 959 |
| Resize | 7 / 67 | 0 / 0 |
| Paint | 138 / 1046 | 56 / 950 |
| Texture upload and its frame wait | 573 / 2862 | 512 / 3317 |

Cold large-cover reads include generating the mock copy: median / worst per job was 20 / 577 ms before and 532 / 2568 ms after. Across that candidate run, mock cache misses took 524 / 5036 ms median / worst to resize and encode; hits took 1 / 318 ms to read. This helps explain why the cold path did not improve.

Browser process memory snapshots for the large-cover second opening were 674 / 686 MiB before and 560 / 580 MiB after. The mock disk cache was 0 before and 4967 / 5067 KiB after. For 500 small covers, second-opening memory was 540 / 544 MiB before and 547 / 549 MiB after, with no mock disk cache. These are snapshots rather than peak memory or Android application measurements.

For large covers, the slowest 1% of frame intervals corresponded to 6.0 / 5.4 FPS median / worst across second-opening runs before and 5.2 / 4.3 FPS after. This software-rendered result does not establish equivalent movement. The Actions measurement did not check every rendered frame for black flashes.

This is a page-level proxy, not a phone benchmark: the mock server's `sharp` encoder is not `BitmapFactory`; it does not include Android SAF reads or hashing; Chrome throttles the page but not the workers or Node server; and SwiftShader is not the phone's GPU. It does not measure battery, heat, or peak memory. The exact real-phone procedure is in [android-cover-measurement.md](android-cover-measurement.md). Raw per-run records are in the `cover-actions-*.jsonl` files next to this report.
