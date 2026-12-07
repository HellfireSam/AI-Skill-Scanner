**CHANGE LOG (times UTC)**
| Time | Change |
| --- | --- |
| 13:38 | Deploy checkout-api v5.14.2 — cache TTL 300 s → 900 s (CHG-2291) |
| 13:55 | Rollback checkout-api to v5.14.1 (CHG-2291) |
| 14:47 | Manual restart of cache-3 pod — `kubectl delete pod` audited to the `svc-oncall` service account; no incident-channel entry |
| 16:52 | Error rate under 1% |
| 16:55 | Incident closed |

**`token-client.yaml` (excerpt)**
```yaml
token_provider:
  base_url: https://api.paytoken.example
  tls:
    pinned_intermediate_sha256: "b7e2...9c11"   # pinned per security policy SEC-14
    allow_rotation_override: false               # requires a change ticket
  retry:
    max_attempts: 6
    backoff: fixed                              # 2 s between attempts
```
