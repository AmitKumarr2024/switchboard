# B4 Pigeon webhook session log

This is a work log for the B4 implementation session, not an exported
conversation transcript. The assessment requires exported transcripts for
every AI session; export and include the actual transcript before submission.

## User request

Implement Pigeon inbound webhook processing for Switchboard using the
assessment contracts, preserve existing modules, and do not run tests,
typechecks, builds, or assessment checks. The user also requested an AI log.

## Work record

- Read `BRIEF.md`, `START_HERE.md`, `PIGEON.md`, and the existing server
  bootstrap, Pigeon event repository/types, workspace/conversation/message
  repositories, and `.env.example`.
- Confirmed the documented signature format is
  `t=<unix seconds>,v1=<hex HMAC-SHA256>` over
  `<timestamp>.<raw request body>`, signed with the Pigeon webhook secret.
- Implemented signature verification, request schema checks, durable event
  claiming and retry behavior, inbound message persistence, and outbound
  message status updates.
- Preserved the rule to avoid logging signatures, webhook secrets, or payloads.
- No verification commands were run, as requested.

## Decisions and known limits

- Unknown event types and unconfigured workspaces are persisted and
  acknowledged without application-side effects, matching Pigeon's retry
  contract.
- Known workspace IDs are resolved through the configured Pigeon API-key map;
  workspace records are ensured through the existing repository.
- A webhook whose event is actively leased by another server receives a
  retryable `503`; a previously processed duplicate receives `204`.
- This file is not the required exported AI transcript. Add the actual
  transcript export before assessment submission.
