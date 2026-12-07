**MONITORING EXPORT — Aurora checkout-api, 12 November 2026**
*Alert feed timestamps are recorded in the operations console's local timezone, **SGT (UTC+8)**. Metric aggregates are reported in UTC.*

**Alert feed (SGT):**
| Time | Alert |
| --- | --- |
| 21:58 | [P2] checkout-api p95 latency 2,340 ms (threshold 800 ms) |
| 22:02 | [P1] checkout-api 5xx rate 38% over 5 min (threshold 5%) |
| 22:09 | [P2] payment-token client: TLS handshake failed — certificate not trusted (1,204 occurrences) |
| 22:31 | [P2] retry queue depth 18,000 (threshold 2,000) |
| 23:02 | [P1] 5xx rate remains 36% |
| 00:47 (13 Nov) | [INFO] checkout-api pod cache-3 restarted |
| 00:52 (13 Nov) | [P1] 5xx rate 12% |
| 00:37–00:40 (13 Nov) | see vendor status page for certificate update |

**Metrics (UTC):** checkout sessions in the affected window **26,000**; peak 5xx rate **38%**; failed checkout attempts **9,880**; p95 latency peak **2,340 ms**; retry queue peak **18,000**; first 5xx above threshold **14:02 UTC**; 5xx back under 1% **16:52 UTC**.

**Log availability:** checkout-api application logs for **14:10–14:25 UTC** are unavailable (log rotation deleted the segment before archival). Retry-queue metrics for that window are present.
