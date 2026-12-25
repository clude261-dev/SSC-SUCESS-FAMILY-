# Security Specification — SSC Success Point Family

## 1. Data Invariants
1. **Identity & PII Isolation**: Public member profiles at `/users/{userId}` never store `email`, `phone`, or `address`. Email addresses live exclusively at `/users/{userId}/private/info` readable only by `owner` or `admin`.
2. **Self-Role Lock**: Newly created `/users/{userId}` documents must have `role == 'member'` (unless verified bootstrap admin email). Members cannot update their own `role`.
3. **Immutable Ownership & Timestamps**: `uid`, `authorId`, `ownerId`, `userId`, and `createdAt` cannot be modified after creation. Create timestamps must equal `request.time`; update timestamps must equal `request.time`.
4. **Channel Allowlist**: Messages inside `/channels/{channelId}/messages/{messageId}` must match one of the 6 valid channels (`general`, `suggestions`, `math-science`, `bangla-english`, `ict-gk`, `exam-help`) and `data.channelId == channelId`.
5. **Upvote Atomicity**: Upvoting a suggestion at `/suggestions/{suggestionId}` must update `upvotesCount` by exactly `+1` or `-1` in sync with `/suggestions/{suggestionId}/upvotes/{request.auth.uid}` via `existsAfter()`.
6. **Point Bounds**: Members cannot arbitrarily inflate leaderboard points (`points` update delta bounded to `0..200`, `quizzesCompleted` delta bounded to `0..1`).
7. **Admin-Only Notices & Pins**: Only verified admins (`abraraminutshob@gmail.com` with `email_verified == true` or active `role == 'admin'` user doc) may create/update/delete `/notices/{noticeId}` or toggle `pinned` on `/suggestions/{suggestionId}`.
8. **Public Suggestions vs Private User Notes**: Only verified Owner/Admins may publish `visibility == 'group'` suggestions visible to all active members. Regular members may only create `visibility == 'private'` personal notes, which are strictly readable/listable/editable/deletable only by their author (`authorId == request.auth.uid`).

## 2. The "Dirty Dozen" Malicious Payloads (All Must Fail with PERMISSION_DENIED)
1. **Role Self-Promotion on Create**: `{ uid: "u1", role: "admin", ... }` -> DENIED
2. **Role Escalation on Update**: `{ role: "admin", updatedAt: serverTimestamp }` -> DENIED
3. **PII Cross-Read**: User `u2` reads `/users/u1/private/info` -> DENIED
4. **Shadow Field Injection**: Suggestion create includes `isVerified: true` -> DENIED
5. **Spoofed Authorship**: Chat message with `authorId: "victimUid"` -> DENIED
6. **Unverified Admin Email Spoof**: Token with `email: "abraraminutshob@gmail.com", email_verified: false` -> DENIED
7. **ID Poisoning**: Document ID of length 200 or containing `$` / spaces -> DENIED
8. **Fake Timestamp**: Suggestion create with `createdAt: Timestamp(2020-01-01)` -> DENIED
9. **Oversized Content Payload**: Message `text` length 5000 (> 2000) -> DENIED
10. **Non-Admin Notice Create**: Regular member writes `/notices/n1` -> DENIED
11. **Arbitrary Leaderboard Inflation**: Member updates `points` from `10` to `99999` -> DENIED
12. **Cross-User Task Tampering**: User `u2` lists/creates `/users/u1/tasks/t1` -> DENIED
