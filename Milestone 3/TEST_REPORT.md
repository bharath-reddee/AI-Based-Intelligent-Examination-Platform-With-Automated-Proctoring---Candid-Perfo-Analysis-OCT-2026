# Milestone 3 — Comprehensive Verification & Test Report

**Execution Date**: 2026-11-21  
**Environment**: Windows 11 (PowerShell), Python 3.14.8, Node.js 18+, Neon Serverless PostgreSQL  
**Test Suite File**: `Milestone 3/backend/scripts/test_milestone3_proctoring_suite.py`  
**Overall Status**: **PASSED (14 / 14 Tests — 100% Pass Rate)**

---

## 1. Test Execution Summary

| # | Test Case Description | Tested Route / Mechanism | Status | Notes |
|---|-----------------------|--------------------------|:------:|-------|
| 1 | Authenticated Entity Discovery | User authentication & approval lookup | **PASS** | Validated teacher and student accounts |
| 2 | Candidate Biometric Face Enrollment | `POST /exams/student/face/enroll` | **PASS** | Successfully saved reference face and 3D landmarks |
| 3 | Candidate Face Status Check | `GET /exams/student/face/status` | **PASS** | Returned active enrollment status and timestamp |
| 4 | Pre-Exam Face Verification Match | `POST /exams/student/face/verify` | **PASS** | Normalized cross-correlation score: 0.78 |
| 5 | Exam Creation with Proctoring Config | `POST /exams/teacher` | **PASS** | Created exam with custom proctoring limits |
| 6 | Dynamic Proctoring Settings Update | `PUT /exams/teacher/{id}/proctoring-settings` | **PASS** | Successfully altered limits and grace period |
| 7 | Student Exam Start & Biometric Probe | `POST /exams/student/{id}/start` | **PASS** | Attempt linked to live verified face probe |
| 8 | Tab-Switch Incident Logging & Limit | `POST /exams/student/attempts/{id}/proctoring-event` | **PASS** | Logged 3 incidents; accurately triggered auto-submit flag |
| 9 | Multiple-Face Incident Tracking | `POST /exams/student/attempts/{id}/proctoring-event` | **PASS** | Multi-face counter incremented with severity escalation |
| 10 | Centralized Automatic Exam Submission | `POST /exams/student/attempts/{id}/submit` | **PASS** | Trigger: `tab_switch_limit_exceeded`, evaluated score: 10.0 |
| 11 | Submission Idempotency Enforcement | `POST /exams/student/attempts/{id}/submit` | **PASS** | Duplicate submission returned identical score without error |
| 12 | Automatic Submission via Timer Expiry | `POST /exams/student/attempts/{id}/submit` | **PASS** | Trigger: `timer_expired`, successfully marked attempt |
| 13 | Teacher Proctoring Report Generation | `GET /exams/teacher/{id}/proctoring-report` | **PASS** | Successfully audited candidate with 7 timeline events |
| 14 | Teacher Submission Detail & Audit | `GET /exams/teacher/{id}/submissions/{id}` | **PASS** | Verified biometric probe and full event timeline |

---

## 2. Frontend Build & Layout Verification

### Production Build
- Command: `npx vite build` in `Milestone 3/frontend`
- Result: **SUCCESS (Zero errors)**
- Modules Transformed: 2,016 modules
- Build Time: 3.78 seconds
- Output Chunking: Assets bundled and compressed into `dist/`

### Visual Alignment Verification
- Command: `node scripts/verify_alignment.cjs` in `Milestone 3/frontend`
- Result: **17 / 17 checks PASSED (100%)**
  - Standardized header height token: `--rg-header-height: 72px`
  - Fixed sidebar height locking: exactly 72px height
  - Shared authenticated architecture: Admin, Teacher, and Student share synchronized layout tokens

---

## 3. Incident Debouncing Verification

- **Browser Context**: Tab switching triggers both `blur`, `visibilitychange`, and `fullscreenchange` almost simultaneously.
- **Verification Result**: The 3.5-second active timestamp debouncing lock prevented duplicate increments for a single incident. Rapid subsequent events within the debounce window were safely coalesced into one recorded telemetry incident.

---

## 4. Idempotency Verification

- **Concurrency Scenario**: Rapid consecutive requests to `/exams/student/attempts/{id}/submit` simulating multiple simultaneous violation triggers.
- **Verification Result**: First request processed the answers, graded the submission, and flagged `auto_submitted=True`. The second request acquired the submission state, detected that the attempt was already submitted, and safely returned the authoritative cached result without duplicating scores or raising conflicts.
