# AI-Based Intelligent Examination Platform with Automated Proctoring & Candidate Performance Analysis (Milestone 3)

## Overview

**Milestone 3** delivers the next generation of the AI-Based Intelligent Examination Platform, augmenting the comprehensive examination engine of Milestone 2 with **enterprise-grade, real-time automated AI proctoring**, biometric identity verification, and an idempotent automated submission pipeline.

The platform provides complete test lifecycle management for educational institutions and examination boards, supporting both subjective and objective assessments, automated grading, candidate performance analytics, and continuous proctoring telemetry.

---

## What's New in Milestone 3

1. **Advanced Tab-Switch & Window Telemetry**:
   - Multi-event tracking: Page Visibility API (`visibilitychange`), window blur/focus events (`window.blur`, `window.focus`), and full-screen state transitions (`fullscreenchange`).
   - Incident debouncing lock (3.5s) ensuring multi-event triggers for a single incident do not produce duplicate violation counts.
   - Real-time student HUD: Live violation counter (`Tab Switches: X / Y`, `Warnings Remaining: Z`).
   - Modal warning dialog displayed upon return to the examination window with clear violation explanations and auto-submission warnings.
   - Teacher-configurable maximum allowed tab switches (defaults to 3).

2. **Real-Time Multiple-Face Detection**:
   - Browser-native computer vision powered by `@mediapipe/tasks-vision` FaceLandmarker (detects 0, 1, or >1 faces in real time from live camera stream).
   - Configurable grace period (defaults to 3 seconds) with cooldown mechanisms to eliminate false positives from quick head movements.
   - Live proctoring status panel displaying:
     - `Face Detection: Active`
     - `Faces Detected: N`
     - `Multiple Faces: X`
     - `Face Violations: Y`
   - Instant warning banner when additional individuals appear in the frame.
   - Auto-submission trigger when multiple-face violations exceed permitted thresholds.

3. **Facial Recognition & Candidate Identity Verification**:
   - Biometric profile enrollment: High-resolution reference face capture and 3D facial landmark mesh extraction (468 points).
   - Pre-examination identity verification gating: Live probe comparison against registered reference face using normalized cross-correlation and facial geometry distance ratios.
   - Identity verification badge on examination screen (`Verified Candidate` / `Mismatch Warning`).
   - Continuous absence detection (No-Face detection) with configurable grace periods and cooldowns.
   - Teacher proctoring audit showing side-by-side reference face and live examination snapshot with matching confidence score.

4. **Centralized & Idempotent Automatic Exam Submission**:
   - Single unified submission pipeline `submitExam(reason)` called by all 5 automated triggers:
     - `tab_switch_limit_exceeded`
     - `multiple_faces_limit_exceeded`
     - `no_face_limit_exceeded`
     - `identity_mismatch_limit_exceeded`
     - `timer_expired`
   - Instant response freeze: stops accepting answers, preserves selected and cached responses, records final violation telemetry, and locks database attempt status.
   - Idempotent backend transaction: duplicate requests or simultaneous event firings resolve gracefully without duplicate calculations or state corruption.
   - Comprehensive Submission Confirmation modal detailing the submission cause, final score, and violation audit.

5. **Teacher Proctoring Controls & Audit Reports**:
   - Proctoring configuration panel during exam creation: toggles for tab-switch monitoring, multi-face detection, no-face detection, identity verification, auto-submission, configurable violation limits (1–10), grace period (1–10s), and face detection confidence (0.1–1.0).
   - Dynamic settings update API: teachers can adjust proctoring thresholds anytime.
   - Real-time Proctoring Audit & Reports tab in Teacher Results view, featuring candidate cards, biometric comparisons, and chronological proctoring violation timelines.

---

## Architecture & Technology Stack

```
                                  MILESTONE 3 ARCHITECTURE
                                  
    +----------------------------------------------------------------------------+
    |                             REACT FRONTEND (Vite)                          |
    |                                                                            |
    |  +------------------------+  +----------------------+  +-----------------+ |
    |  | Student Exam Interface |  | Live AI Proctoring   |  | Teacher Exam    | |
    |  | - HUD & Live Timer     |  | - Page Visibility    |  |   Management    | |
    |  | - Centralized Submit   |  | - MediaPipe Vision   |  | - Proctoring    | |
    |  | - Answer Auto-Save     |  | - Biometric Matcher  |  |   Config Panel  | |
    |  +------------------------+  +----------------------+  +-----------------+ |
    +---------------------------------------|------------------------------------+
                                            | REST API / JWT
    +---------------------------------------v------------------------------------+
    |                             FASTAPI BACKEND                                |
    |                                                                            |
    |  +------------------------+  +----------------------+  +-----------------+ |
    |  | Exam Management Router |  | Proctoring Telemetry |  | Biometrics &    | |
    |  | - CRUD & Assignments   |  | - Event Logging      |  | AI Service      | |
    |  | - Idempotent Submit    |  | - Threshold Engine   |  | - Face Service  | |
    |  +------------------------+  +----------------------+  +-----------------+ |
    +---------------------------------------|------------------------------------+
                                            | PostgreSQL Driver
    +---------------------------------------v------------------------------------+
    |                        NEON POSTGRESQL DATABASE                            |
    |  - students, teachers, exams, exam_attempts, proctoring_events, answers    |
    +----------------------------------------------------------------------------+
```

---

## Directory Structure

```
Milestone 3/
├── backend/
│   ├── database.py              # PostgreSQL database engine and session
│   ├── main.py                  # FastAPI application entrypoint
│   ├── models.py                # SQLAlchemy ORM models with Milestone 3 columns
│   ├── schemas.py               # Pydantic v2 schemas and request/response models
│   ├── routers/
│   │   ├── auth.py              # Authentication and JWT issuance
│   │   ├── exams.py             # Exams, attempts, proctoring, and biometrics APIs
│   │   ├── teachers.py          # Teacher management routes
│   │   └── students.py          # Student management routes
│   ├── services/
│   │   ├── face_service.py      # Face landmark ratios & image similarity engine
│   │   ├── ai_service.py        # Gemini AI question generation & subjective grading
│   │   └── auth_service.py      # Passlib hashing and JWT utilities
│   └── scripts/
│       ├── migrate_milestone3_proctoring.py     # Database schema migration
│       └── test_milestone3_proctoring_suite.py  # 14-point automated test suite
├── frontend/
│   ├── src/
│   │   ├── components/          # Reusable UI components & layouts
│   │   ├── pages/
│   │   │   ├── StudentExamAttempt.jsx     # Exam attempt with proctoring HUD & submitExam
│   │   │   ├── StudentExamReadiness.jsx   # Biometric face enrollment & pre-exam check
│   │   │   ├── TeacherCreateExam.jsx      # Exam creation with proctoring config
│   │   │   └── TeacherExamResults.jsx     # Proctoring reports & biometric comparison
│   │   └── services/
│   │       ├── proctoringService.js       # MediaPipe FaceLandmarker & multi-face vision
│   │       └── api.js                    # Axios client with interceptors
│   ├── vite.config.js
│   └── package.json
├── README.md
├── SETUP_GUIDE.md
├── FEATURES.md
├── API_DOCUMENTATION.md
└── TEST_REPORT.md
```

---

## Quick Start

### 1. Backend Server
```powershell
cd "Milestone 3\backend"
& "venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend Development Server
```powershell
cd "Milestone 3\frontend"
npm run dev
```
Open [http://localhost:5173](http://localhost:5173) in your browser.
