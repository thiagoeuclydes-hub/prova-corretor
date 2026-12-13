# Security Specification — Correção & Prova Flash

## 1. Data Invariants
1. **Global Deny**: Any unspecified Firestore path is denied by default (`/{document=**}`).
2. **Exam Ownership & Schema**: Every document in `/exams/{examId}` must have a valid ID (`^[a-zA-Z0-9_-]+$`, <= 128 chars), strict required/allowed keys, `ownerUid == request.auth.uid` on creation, `teacherUsername == 'professor.thiago'`, immutable `ownerUid`/`teacherUsername`/`createdAt`, and server-enforced `createdAt`/`updatedAt == request.time`.
3. **Referential Integrity for Results**: Every document in `/exam_results/{resultId}` must reference an existing parent exam via `exists(/databases/$(database)/documents/exams/$(incoming().examId))`, enforce numeric bounds on scores (`0 <= score <= 1000`), and store `answers` as a bounded native list (`<= 50` items) rather than JSON strings.
4. **Private User API Key Isolation**: `/users/{userId}/private/{docId}` is strictly isolated to `request.auth.uid == userId`, preventing cross-user access to saved Gemini API keys.
5. **No Client-Delegated List Queries**: Every `allow list` rule explicitly evaluates `resource.data` (`teacherUsername == 'professor.thiago'` or `ownerUid == request.auth.uid`).

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/exams/PRV-123` (`request.auth == null`) -> `PERMISSION_DENIED`.
2. Shadow field injection on exam create (`{ ..., isAdmin: true }`) -> `PERMISSION_DENIED` (`hasOnly` check).
3. Identity spoofing on exam create (`ownerUid: 'other-uid'`) -> `PERMISSION_DENIED`.
4. Oversized document ID injection (`150` chars or invalid characters like `../etc`) -> `PERMISSION_DENIED` (`isValidId`).
5. Orphaned result creation (`examId: 'NON_EXISTENT'`) -> `PERMISSION_DENIED` (`exists()` check).
6. Timestamp tampering (`createdAt: '2020-01-01'`) -> `PERMISSION_DENIED` (`== request.time`).
7. Immutable field overwrite on exam update (modifying `createdAt` or `ownerUid`) -> `PERMISSION_DENIED`.
8. Type poisoning on `totalScore` (sending string `"10"` or negative `-5`) -> `PERMISSION_DENIED`.
9. Unbounded array injection (`questions` with 1000 items) -> `PERMISSION_DENIED` (`.size() <= 50`).
10. Cross-user private API key read (`GET /users/victimUid/private/api_config` by `attackerUid`) -> `PERMISSION_DENIED`.
11. Blanket collection list without `teacherUsername` scoping -> `PERMISSION_DENIED`.
12. Result score exceeding bounds (`score: 99999`) -> `PERMISSION_DENIED`.
