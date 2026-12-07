**AURORA CHECKOUT INCIDENT — POSTMORTEM (DRAFT)**

**Impact.** 38% of checkout sessions failed for roughly 2.5 hours; approximately **12,400 failed checkout attempts**.

**Root cause.** Deployment **CHG-2291** (cache TTL increase) at 13:38 UTC caused stale payment-token certificates to be cached, so the token client presented an expired chain. The rollback at **13:55 UTC resolved the incident**.

**Timeline (UTC).** 22:02 5xx spike; 22:31 retry queue grows; 23:02 still failing; 00:47 recovery; 01:02 incident closed.

**Contributing factors.** Insufficient monitoring.

**Action items.** Improve monitoring; review the change process.

**Owner.** Ravi Okafor (on-call SRE) to complete the review by 20 November.
