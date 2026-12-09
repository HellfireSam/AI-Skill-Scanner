# ADR-0056: AI Skill Scanner identity and the retired Demo framing

**Status:** accepted (9 December 2026; tickets #219/#220). Records the product rename to **AI Skill Scanner**, the authorised use of the PwC logo, and the retirement of the Demo/Pilot/synthetic framing from the interface. Supersedes the "keep the product name Prompting Fluency" brand decision in [PRODUCT.md](../../PRODUCT.md) and the "no PwC logo, wordmark or trademark" rule in [DESIGN.md](../../DESIGN.md); amends Product Principle 5 ("Synthetic is labelled"). Nothing here changes the retention decision in [ADR-0018](0018-pilot-retention-deferred.md) or the governance claims elsewhere.

## Context

Two identity decisions kept the built product from being presentable as a mature platform:

1. The interface still carried the working title **Prompting Fluency**, its own chevron mark and a serif
   wordmark, while the visual world is the client's. The client authorised the use of the PwC logo and
   asked for the product to be presented as **AI Skill Scanner**.
2. The interface and seeded content still described the seeded catalogue as **Demo** or **synthetic**
   data — a grey utility strip, a "PwC Demo" Organization, a "Demo Admin" account, a "Demo seed"
   configuration actor, "Demo attempt" labels and scenario statements that called their companies
   synthetic. That framing is accurate for developer tooling but reads as a quiz toy in front of the
   executives and employees the pilot is shown to.

The platform's honesty commitments do not depend on that user-facing wording: seeded Attempts and
Validations are engine-produced, fixture-backed records, and their provenance stays visible in the
developer docs, the ADR set and the committed fixture files. What changes is where the labelling lives.

## Decision

1. **The product is AI Skill Scanner.** The name appears in the metadata title, the signed-out and
   signed-in chrome, the favicon, the seeded Organization and product docs. No user-facing surface
   carries "Prompting Fluency" any more.
2. **The PwC logo brands the platform**, under the client's authorisation. The header and signed-out
   surfaces render the PwC lockup, a hairline divider and the **AI Skill Scanner** wordmark; the favicon
   crops the coloured PwC mark from the same lockup. The logo is reproduced as an inline local asset so no network request is
   needed and no third-party asset loader is introduced. The design system (palette, typography, flat
   hairlines, the four orange jobs) is unchanged.
3. **The Demo framing leaves the interface.** The grey utility strip is retired (its dead CSS removed),
   the seeded Organization is **PwC Hong Kong**, the seeded admin is **Practice Admin**, the configuration
   actor is **Initial setup**, seeded attempt labels are assessment attempts, and seeded scenario
   statements no longer call their fictional companies synthetic. Invite, sign-in and seeded Question
   copy read as ordinary production content.
4. **Product Principle 5 is amended, not abandoned.** The interface may present seeded records as the
   product's ordinary data; synthetic/fixture provenance is recorded in the developer docs, ADRs and
   committed fixture files, and no real customer, benchmark or client claim is invented or implied.
   Seeded Attempts remain synthetic fixtures for engineering purposes and are labelled as such in the
   docs that describe them.
5. **The identity change is presentation only.** No Session, Event, Attempt, Validation, scoring,
   tenancy or retention behaviour changes. Historical records keep the names and words they froze.

## Alternatives rejected

- **Keep the working title and the invented chevron mark.** The platform is shown as the client's
  product; a second, invented wordmark competes with the brand it is presented under.
- **Keep a "Demo" disclosure in the interface.** It is honest about fixtures but frames the measurement
  as a demonstration; the same honesty is available in the developer docs without the toy framing.
- **Remove synthetic provenance everywhere, including the docs.** That would let seeded fixtures be
  mistaken for real customer evidence, which the product principles forbid.
- **Re-record every committed fixture so assessment material loses its "(synthetic)" markers now.**
  Those markers sit inside seeded provider/judge fixture payloads; changing them without a live
  re-record would break the offline demo and the G5 acceptance replay. Material-level wording therefore
  waits for a committed re-record (see consequences).

## Consequences

- The platform presents under one identity: PwC logo, AI Skill Scanner name, unchanged visual system.
- Existing databases keep working: the seed renames the existing seeded Organization in place and the
  schema is untouched.
- The internal vocabulary for seeded data ("seed profile", "demo data" in developer docs) stays, because
  it describes engineering fixtures rather than the interface.
- Case-file material recorded before this decision still carries "(synthetic)" markers inside committed
  provider and judge fixtures; removing them needs a fresh live recording of those fixtures (`npm run
  fixtures:generate`, `fixtures:validations`, `fixtures:acceptance`) and is tracked as follow-up rather
  than disguised as a copy edit.
