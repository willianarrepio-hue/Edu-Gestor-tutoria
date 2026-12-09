# Security Specification: Strict Tutor-Specific Isolation

This document outlines the strict Firestore security rules preventing any tutor—including the Master account and general SP-domain teachers—from viewing, listing, or modifying students registered by other emails. The sole global exception is read-only visibility granted to vice-principals and coordinators registered in `global_coordinators`.

## Mappings and Rules

### 1. `global_coordinators/{coordEmail}` Collection
- **Read (`get`)**: Permitted to Master (to manage the list) or to an authenticated user reading their own normalized email document (`userEmailLower() == coordEmail`).
- **Read (`list`) / Create / Update / Delete**: Strictly restricted to Master. Payload requires `{ email, name, role in ['vice_diretor', 'coordenador'], addedBy, createdAt }` with `email == coordEmail`.

### 2. `students/{studentId}` Collection
- **Read (`get`)**: Permitted ONLY if:
  - Unauthenticated (`!isSignedIn()`) for the Family Portal (`?family=<studentId>`),
  - User is a registered Global Coordinator (`isGlobalCoordinator()`), or
  - User is directly associated with the student (`tutorId == request.auth.uid`, `createdBy`, `tutorContact`, or `approvedProfessors`).
  - Master and other SP-domain teachers have NO cross-tutor `get` access.
- **Read (`list`)**: Permitted ONLY if:
  - User is a registered Global Coordinator (`isGlobalCoordinator()`),
  - Unauthenticated (`!isSignedIn()`) for the initial Family Portal lookup dropdown, or
  - Query constrains records to the signed-in user's ownership (`tutorId == request.auth.uid`, `createdBy == userEmailLower()`, `tutorContact == userEmailLower()`, or `userEmailLower() in approvedProfessors`).
- **Create**: Authenticated non-coordinator users only, requiring `incoming().tutorId == request.auth.uid` and valid `Student` fields (`name`, `class`, `tutorId`).
- **Update**:
  - Full update: Strictly restricted to directly associated non-coordinator tutors (`!isGlobalCoordinator() && isDirectStudentEditor(existing())`), preserving `tutorId`.
  - Family Portal update: Limited strictly to `['phone', 'address', 'birthDate', 'family', 'updatedAt', 'lastFamilyAccess', 'passwordRecoveryRequested', 'familyAccessStatus', 'familyPassword']` (unauthenticated `!isSignedIn()`).
- **Delete**: Strictly restricted to directly associated non-coordinator tutors (`!isGlobalCoordinator() && isDirectStudentEditor(existing())`).

### 3. Student Subcollections (`evolution/current`, `academic/current`, `agreements/history`, `accessLogs/{logId}`)
- **`evolution/current`, `academic/current`, `agreements/history`**:
  - **Read**: Unauthenticated Family Portal (`!isSignedIn()`), Global Coordinators (read-only), or the owning/approved tutor (`isAuthorizedStudentOwner(studentId)`).
  - **Write**: Strictly restricted to `!isGlobalCoordinator() && isAuthorizedStudentOwner(studentId)`.
- **`accessLogs/{logId}`**:
  - **Read**: Restricted to Global Coordinators or the owning/approved tutor (`isAuthorizedStudentOwner(studentId)`).
  - **Create**: Allowed for valid IDs by Family Portal (`!isSignedIn()`) or owning/approved tutor (`isAuthorizedStudentOwner(studentId)`).

### 4. `collective_tutoring/{meetId}` Collection
- **Read (`get`, `list`)**: Authenticated Global Coordinators (read-only) OR authenticated tutors where `resource.data.tutorEmail == userEmailLower()`.
- **Create / Update / Delete**: Non-coordinator authenticated tutors where `tutorEmail == userEmailLower()` (immutable `tutorEmail` on update).

### 5. `schedules/{scheduleId}` Collection
- **Read (`get`, `list`)**: Unauthenticated Family Portal (`!isSignedIn()`), Global Coordinators (read-only), or authenticated tutors where `resource.data.tutorId == request.auth.uid`.
- **Create / Update / Delete**: Non-coordinator authenticated tutors where `tutorId == request.auth.uid` (immutable `tutorId` on update).

### 6. `user_access/{userId}` Collection
- **Get**: Authenticated user reading their own document (`request.auth.uid == userId`) or Master.
- **Create**: Authenticated user creating their own `'pending'` access request (`request.auth.uid == userId`).
- **List / Update / Delete**: Strictly restricted to Master.

### 7. `settings/{settingId}` Collection
- **Get**: Authenticated users reading `'email_config'`.
- **Create / Update**: Authenticated non-coordinator users writing valid `{ webhookUrl, updatedAt }` to `'email_config'`.
