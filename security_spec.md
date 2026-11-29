# LUNA AI Security Specification (Firestore Rules)

## 1. Data Invariants
1. **Strict Ownership**: Every conversation, message, coding project, project file, generated artifact, and execution plan belongs to a single verified `userId` matching `request.auth.uid`.
2. **PII Isolation**: `/users/{userId}` documents contain user email addresses and preferences; only the document owner or a verified admin may read or update them. No blanket `isSignedIn()` reads exist.
3. **No Self-Privilege Escalation**: Users cannot create `/users/{userId}` with `role: "admin"`, cannot modify their own `role` field on update, and cannot write to `/admins/{userId}` unless they are already a verified admin.
4. **Master Gate Relational Integrity**: Subcollections (`/conversations/{conversationId}/messages/{messageId}` and `/projects/{projectId}/files/{fileId}`) validate parent existence and ownership via `get()` on single-document operations and enforce `userId == request.auth.uid` on list queries.
5. **Immutability & Temporal Integrity**: `createdAt`, `userId`, `id`, and `uid` cannot be mutated after creation, and timestamps must match `request.time`.
6. **Terminal State Locking**: Once an `ExecutionPlan` reaches `status: "completed"`, non-admin updates are blocked.
7. **Published Sites (Non-PII Public Serving, Owner-Scoped Writes)**: `/published_sites/{siteSlug}` stores only public static website files (`html`, `css`, `javascript`, `text`) with zero PII. Individual `get` is public by validated slug for web serving, while `list`, `create`, `update`, and `delete` remain strictly restricted to the verified owner (`userId == request.auth.uid`) or verified admin.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Create `/conversations/c1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Create `/users/u1` with `email: "nity.sama@gmail.com"` and `email_verified: false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Role**: Create `/users/attacker` with `role: "admin"` -> `PERMISSION_DENIED`.
4. **Role Escalation Update**: Update `/users/u1` changing `role` from `"user"` to `"admin"` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Create `/conversations/c1` including an undeclared field `isFeatured: true` -> `PERMISSION_DENIED`.
6. **Cross-Tenant Identity Spoofing**: Create `/conversations/c1` as `uid_A` with `userId: "uid_B"` -> `PERMISSION_DENIED`.
7. **PII Blanket Read**: Read `/users/uid_A` as authenticated `uid_B` -> `PERMISSION_DENIED`.
8. **Blind List Scraping**: List `/conversations` without `where("userId", "==", auth.uid)` -> `PERMISSION_DENIED`.
9. **Path Variable Poisoning**: Create `/projects/invalid$id!with/junk` -> `PERMISSION_DENIED`.
10. **Orphaned Subcollection Write**: Create `/projects/nonexistent/files/f1` -> `PERMISSION_DENIED`.
11. **Backdated Timestamp Spoofing**: Create `/artifacts/a1` with `createdAt` different from `request.time` -> `PERMISSION_DENIED`.
12. **Terminal State Mutation**: Update `/plans/p1` after `status` is `"completed"` as a standard user -> `PERMISSION_DENIED`.
