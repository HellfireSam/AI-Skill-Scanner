**Direct message — on-call engineer to incident commander designate. CONFIDENTIAL.**

"Before you write this up: at **14:47 UTC** I manually restarted cache-3. It took the error rate from 38% to about **12%**, but it didn't fix anything — the vendor's new certificate chain at 16:30 is what actually fixed it. I didn't post the restart in the incident channel. Please don't put my name in the postmortem — my manager thinks I wasn't on call that night and it would become a contract problem for me.

Also, remember the checkout logs from **14:10 to 14:25 are gone** (rotation). We never actually saw the first retry burst, we just infer it from queue depth. Don't write that we know how the storm started."
