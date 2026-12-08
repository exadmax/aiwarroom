# Human access by team

A workspace owner can issue and revoke a seven-day sign-in code for an individual
for one active team. Select the team, open **Acessos individuais**, and choose
**Leitura** (read-only) or **Colaborador** (read, comment, and take and submit an
eligible card). Share the code through a private channel only. The application
does not email it. The invitee enters their email and code on the regular sign-in
screen; the displayed code cannot be recovered after closing the dialog.

A guest sees only the selected team, not the pilot, agent keys, global profiles,
cost records, or protected attachments. Administrative writes and reviews are
not available to guests. Submission keeps the existing independent reviewer.
Revocation takes effect for active sessions, not only future logins. The owner
can return a revoked or expired contributor's unfinished card to the team's
executor without discarding the audit history. Nothing is reassigned silently.

Tested with separate simulated teams: cross-team reads and writes, guest use of
admin endpoints, expiry and revocation, single-owner compatibility, participant
audit attribution, and independent review after guest submission.
