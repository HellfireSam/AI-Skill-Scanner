HARBOUR WEEKLY CHECK-IN
Wed 16 Dec 2026  10:00-10:45  Mtg Rm 4B + Teams
Present: Mandy Ho (notes), Kelvin Tse, Priya Nair, Andrew Cheung
Apologies: Dr Lam (vendor) - didnt join

- started 10:07, waiting for Kelvin to dial in
- agenda: nightly load / vendor sec report / monitoring / status email

NIGHTLY LOAD
- failed again Mon night, 3rd time this month :(
- cause = date-cast thing, dates coming in as text, rows dropped
- kelvin said he should aim to fix the bug regarding date-cast in the nightly
  load job
- kelvin will also rerun the reconciliation of the claims table once the fix
  is in. both by wed next week
- row count diff approx 10k - will show up in the recon anyway
- old server decom end of Jan, FYI only

VENDOR SEC REPORT
- came in last fri, 48 pgs, mostly boilerplate
- priya will review the vendor's security report. needs to be done by thu
  next week
- vendor wants a call in Jan, no date yet, parked

MONITORING
- too many false alerts overnight, approx 30/night
- Andrew會調整監控 alert threshold，下星期一搞掂
- current threshold 80%, maybe 90?

STATUS EMAIL
- mandy to send the weekly status email to the team, by this fri
- last wk's went out late, sorry

AOB
- xmas lunch Tue 22 Dec, HR booked already
- next check-in Wed 23 Dec, same room
- UPDATE (10:40, end of mtg): priya on leave from mon -> mandy will review
  the sec report instead. same deadline
- ended 10:44
