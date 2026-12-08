# Engineering capacity note — Q3 2027 (synthetic)

**Synthetic material.** Rivermark and every date and figure in this file are invented for an assessment demo. Nothing here describes a real company.

From: Priya Menon, VP Engineering
To: Customer Operations, Product
Date: 26 June 2027
Subject: What Q3 can actually ship

**Q3 has one release slot and one config-change slot.**

- **2.5 release:** code freeze 1 September, ship 15 September.
- **Config-change slot:** no release needed; operations can apply the change from 31 July once Finance signs off.

**2.5 candidates — only one fits the slot.**

| Candidate | Team | Estimate | What it fixes |
| --- | --- | --- | --- |
| Invoice line-item transparency | Billing squad | ~4 weeks | Show the proration and seat-change lines on the invoice and in the billing screen, so a customer's finance team can reconcile the bill without raising a ticket. |
| SSO session-token fix | Identity squad | ~3 weeks | Invalidate the session token on password reset. Today a stale token causes a login loop or a forced re-login; clearing cookies is the workaround. |
| Reporting/export rewrite | Data squad | ~5 weeks | Scheduled reports and exports above 500 rows. |

**The duplicate-charge fix is not a release item.** The "bill in advance on plan change" flag causes the proration and the full month to invoice together. Switching the flag to bill-in-arrears fixes it. Config change, about one week of ops and finance work, no engineering release. Finance must sign off because it changes when customers are billed.

**Crash work is closed.** The Android 13 crash was fixed in 2.4 on 20 May 2027. There is no open crash defect. The only residual is customers on app versions below 2.4 — adoption was 78% at 30 June, and the fix is an update prompt, not new code.

**Not in Q3:** onboarding revamp, mobile redesign, pricing changes. Those are Q4 candidates.
