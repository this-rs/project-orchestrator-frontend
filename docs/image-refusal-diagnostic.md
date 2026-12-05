# Image refusals: operation evidence, not a capability change

The optional `error.image_diagnostic` is attached to one attempted operation.
It is not a permission to attach images, a fresh model catalogue or a routing
decision. Its current G1 wire form contains only
`evidence: { images: boolean, images_source }`.

The frontend accepts a strict boolean and the six sources `unknown`, `adapter`,
`catalog`, `reported`, `configured`, `probed`. Missing or future sources become
`unknown`; malformed or missing evidence creates no diagnostic. The same pure
reader and metadata helper serve live events and persisted history. Existing
message text, refusal code, reason, index, parent and server timestamp remain
available. Invalid/unreadable images and unrelated quota/context errors do not
borrow capability evidence.

The transcript renders the attempted pair's evidence, never the currently
selected pair or its global session atoms. A positive fact followed by
`Unsupported(images)` establishes that this operation was refused; it does not
establish a model limitation or an unported transport. A negative fact names
its source, not a newly measured intrinsic model limit. No helper, catalogue,
provider probe, upload, capability write or routing lookup is triggered by this
rendering. Unknown evidence never opens the existing attachment gate.

## Validation boundary

The 429-line frontend baseline at `bf726541` has been kept byte-for-byte. The
parent observed 18 cases:14 named assertion counterexamples and4 passing
controls, with separate TSC/ESLint results. This source candidate adds a reader,
the two reducer calls, explicit transcript rendering and translations. Its
positive tests and quality gates still require execution and evidence for the
exact candidate; no future green result is asserted here. Repository `tsc -b`
excludes test files and is not their typecheck certificate.

Backend emission, frontend transport and UI rendering are separate evidence
boundaries. This change does not attest a real model's vision, a live account,
distribution, prospective routing parity, or a backend positive test result.
