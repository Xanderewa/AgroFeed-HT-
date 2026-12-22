# AgroFeed Studio Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership Boundary**: Every workspace state, saved scenario, custom ingredient, and private profile belongs exclusively to `{userId}` (`request.auth.uid == userId` and `email_verified == true` for writes).
2. **PII Isolation**: User email and display metadata live exclusively under `/users/{userId}/private/profile` and are never exposed to other users or public queries.
3. **Anti-Privilege-Escalation**: Root account creation only permits `'owner'` role; users cannot escalate themselves to admin or mutate `createdAt` / `ownerId` / `uid`.
4. **Payload Bounds & Path Hardening**: Every ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string has explicit `.size()` bounds, and map sizes are capped to prevent resource poisoning.
5. **Server Timestamps**: `createdAt == request.time` on creation; `updatedAt == request.time` and immutable `createdAt` on updates.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-user read**: Authenticated User B reads `/users/{userA}/private/profile`.
2. **Cross-user scenario write**: Authenticated User B writes to `/users/{userA}/scenarios/sc_1`.
3. **Shadow field injection**: User A creates scenario with an unexpected ghost key `isAdminOverride: true`.
4. **Privilege escalation**: User A creates `/users/{userA}` with `role: 'admin'`.
5. **Role mutation**: User A updates `/users/{userA}` changing `role` field.
6. **Spoofed ownerId**: User A creates `/users/{userA}/scenarios/sc_1` with `ownerId: userB`.
7. **Immutable ownerId change**: User A updates `/users/{userA}/scenarios/sc_1` modifying `ownerId`.
8. **Fake client timestamp**: User A creates scenario with backdated `createdAt` instead of `request.time`.
9. **Path ID poisoning**: User A attempts write to `/users/{userA}/ingredients/bad$id/../../../x`.
10. **Oversized string poisoning**: User A submits `nombre` with 500 chars (> 140 max).
11. **Unverified email write**: Unauthenticated or `email_verified == false` token writes to `/users/{userA}/workspace/state`.
12. **Blanket list scraping**: User B attempts `list` query on `/users/{userA}/scenarios` or `/users`.
