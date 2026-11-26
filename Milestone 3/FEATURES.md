# Milestone 3 — Complete Feature Specification

Milestone 3 integrates every functional capability of Milestone 2 and introduces an advanced real-time AI proctoring suite, biometric identity verification, and an idempotent automated submission architecture.

---

## 1. Advanced Tab-Switch & Window Monitoring

### Core Telemetry Mechanisms
- **Page Visibility API (`document.visibilitychange`)**: Captures when the examination document becomes hidden due to switching tabs or minimizing the browser.
- **Window Focus & Blur (`window.onblur`, `window.onfocus`)**: Captures when the user shifts application focus away from the browser window (e.g., opening another software or external screen).
- **Fullscreen Change API (`document.fullscreenchange`)**: Monitors when the candidate attempts to exit locked fullscreen mode during the examination.
- **Incident Debouncing Lock (3.5 Seconds)**: When an examinee switches away, multiple browser events typically fire in rapid succession (`blur` followed immediately by `visibilitychange`). The system uses an active window timestamp lock that coalesces rapid subsequent signals into a single incident, avoiding false multiple counts for a single tab-switch event.

### User Interface & Feedback
- **Live Monitoring HUD**: Displays in real time:
  $$\text{Tab Switches: } X \text{ / } Y \quad\mid\quad \text{Warnings Remaining: } Z$$
- **Immediate Warning Modal**: Triggered the moment focus returns to the examination window:
  > *"Warning 2: You have switched away from the examination window 2 times. One more violation will automatically submit your examination."*
- **Auto-Submission**: Once tab switches reach the configured maximum, the examination locks immediately and triggers `submitExam('tab_switch_limit_exceeded')`.

---

## 2. Real-Time Multiple-Face Detection

### Computer Vision Pipeline
- Driven by `@mediapipe/tasks-vision` `FaceLandmarker` running client-side with WebAssembly and GPU acceleration.
- Configured with `numFaces: 4` to accurately distinguish between:
  1. **No face visible** (0 faces)
  2. **Exactly one face visible** (1 face — legitimate examinee)
  3. **More than one face visible** (>1 faces — violation)
- Processes live webcam frames at 1000ms intervals using an active video element and HTML5 canvas.

### Violation Prevention & Grace Period
- **Grace Period (Configurable, defaults to 3 seconds)**: Avoids registering momentary detections caused by reflections, posters, or camera adjustments.
- **Cooldown Interval (5 Seconds)**: Once a multiple-face violation is recorded, a cooldown period engages before another violation can be registered.
- **HUD Panel**:
  - `Face Detection: Active`
  - `Faces Detected: 2` (or current count)
  - `Multiple Faces: 1 / 3`
  - `Face Violations: 1`
- **Warning Banner**: Amber/Red animated banner alerting the examinee:
  > *"Multiple faces detected (2). Only the registered candidate is permitted during the examination."*
- **Auto-Submission**: When multiple-face violations exceed the teacher's configured limit, auto-submission executes.

---

## 3. Facial Recognition & Candidate Identity Verification

### Reference Face Enrollment
- During student profile setup or the pre-exam readiness screen, candidates capture an authoritative reference face photo.
- The system extracts 468 3D facial landmark coordinates and persists the reference profile in the database (`reference_face_image`, `face_registered`, `face_registered_at`).

### Pre-Examination Identity Match
- Candidate undergoes a live camera probe before the exam begins.
- Normalized cross-correlation and facial geometry ratios compare the live probe to the registered reference image.
- Both landmark Euclidean distance ratios and luminance/histogram cross-correlations are computed, returning a match confidence score (0.0 to 1.0).
- If match confidence $\ge \text{threshold}$ (defaults to 0.70), the candidate receives a `Verified Candidate` badge and is allowed into the exam.
- The live snapshot and match score are attached directly to the examination attempt (`captured_face_image`, `identity_match_score`, `identity_verification_status`).

### Continuous Absence (No-Face) Detection
- If 0 faces are detected for longer than the grace period (e.g. candidate leaves the desk), a no-face violation is registered.
- The student HUD displays: *"No face detected. Please position yourself directly in front of the webcam."*
- Exceeding the maximum allowed no-face violations triggers automated submission.

---

## 4. Centralized & Idempotent Automatic Examination Submission

### Centralized `submitExam(reason)` Architecture
All examination terminations funnel through a single entrypoint:

```javascript
const submitExam = async (reason = 'candidate_manual') => {
  if (isSubmittingRef.current || hasSubmittedRef.current) return;
  isSubmittingRef.current = true;
  // 1. Freeze interface & timer
  // 2. Stop camera stream & telemetry loops
  // 3. Assemble answers & proctoring metrics
  // 4. POST /exams/student/attempts/:id/submit
  // 5. Present confirmation screen
};
```

### 5 Supported Automatic Submission Triggers
1. `tab_switch_limit_exceeded`
2. `multiple_faces_limit_exceeded`
3. `no_face_limit_exceeded`
4. `identity_mismatch_limit_exceeded`
5. `timer_expired`

### Backend Idempotency & Concurrency Protection
- **Distributed Submission Lock**: Submissions are guarded by attempt-specific locks in Redis (with automatic in-memory fallback), preventing double-counting or racing submission calls.
- **Idempotent Return**: If an attempt is already marked submitted or evaluated, subsequent calls return the existing score and status without error or duplicate DB mutation.
- **Final Submission Modal**:
  - Displays authoritative final score and percentage.
  - Highlights the exact auto-submission trigger.
  - Provides a complete violation telemetry audit breakdown.

---

## 5. Teacher Proctoring Configuration & Audit Reports

### Teacher Proctoring Configuration Controls
During examination creation or through the dedicated settings endpoint, teachers can configure:
- Tab-Switch Monitoring toggle & Maximum allowed switches (1–10, default: 3).
- Multiple-Face Detection toggle & Maximum allowed violations (1–10, default: 3).
- No-Face Detection toggle & Maximum allowed violations (1–10, default: 3).
- Identity Verification toggle & Maximum allowed mismatches (1–5, default: 2).
- Automatic Submission Master Toggle.
- Warning Grace Period in seconds (1–10s, default: 3s).
- Face Detection Confidence Threshold (0.10–1.00, default: 0.70).

### Teacher Proctoring Audit Dashboard & Live Surveillance Desk
Located under Teacher Results:
- **Tab 1: Candidate Submissions**: Displays student roll number, score, outcome, proctoring security flags, and direct links to audit and grade subjective answers.
- **Tab 2: Proctoring Audit & Reports**: Tabular breakdown of all sessions with individual violation columns (Tab Switches, Multi-Face, No-Face), auto-submission status with reason, and full chronological timeline inspection.
- **Tab 3: Live Active Monitoring**: Real-time surveillance desk polling every 4 seconds:
  - Displays live webcam snapshots and face detection state (`1 Face Detected`, `Multiple Faces`, `No Face Visible`).
  - Active examination timer (`MM:SS`) and current question index.
  - Telemetry violation counters against teacher-configured thresholds.
  - Microphone status (`Mic Active`).
  - Suspicious activity alerts with direct drill-down into the candidate's chronological timeline.
- **Biometric Audit Inspection**: Side-by-side display of the student's enrolled reference face and the live webcam probe captured during the exam, showing the verified match confidence score.
- **Chronological Violation Timeline**: Detailed chronological table listing event type, timestamp, severity (`critical`, `high`, `medium`), incident count, and descriptive details.

---

## 6. Student Portal Navigation & Layout

### Permanent Left Sidebar
The Student Portal provides a consistent, standardized left sidebar containing:
1. **Dashboard** (`/student/dashboard`): Student profile, upcoming and available examinations, performance metrics, and recent exam activity.
2. **My Tests** (`/student/tests`): Categorized view of assigned teacher examinations (Upcoming, Available, In Progress, Completed), schedule enforcement, and eligibility gating.
3. **Practice Test** (`/student/mock-tests`): Self-configured diagnostic practice examinations with topic, difficulty, question type, and duration controls.
4. **Results** (`/student/results`): Comprehensive performance scorecards, question-wise evaluation, and topic analytics.

---

## 7. Complete Milestone 2 Feature Preservation

Every core feature from Milestone 2 remains fully functional in Milestone 3:
- Role-based authentication (Student, Teacher, Admin) with approval workflows.
- Rich question bank support (MCQs, Multi-Select, Short Answer, Long Subjective).
- AI Question Generation via Google Gemini.
- AI Subjective Answer Evaluation and automatic scoring.
- Negative marking support with custom penalty fractions.
- Question and option randomization (shuffling).
- Practice tests and mock examinations with instant feedback.
- Candidate performance analysis and historical progress tracking.
