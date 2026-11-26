# Milestone 3 — Proctoring & Examination API Documentation

This document covers the RESTful API endpoints introduced or enhanced in **Milestone 3**. All routes are served under `/exams`.

---

## 1. Candidate Biometric Enrollment & Verification

### `POST /exams/student/face/enroll`
Enrolls a reference face profile image for the authenticated candidate.

- **Authentication**: Bearer Token (Student)
- **Request Body**:
```json
{
  "face_image": "data:image/jpeg;base64,...",
  "landmarks": [
    {"x": 0.521, "y": 0.432, "z": -0.012}
  ]
}
```
- **Response** (HTTP 200):
```json
{
  "status": "success",
  "face_registered": true,
  "message": "Candidate facial profile enrolled successfully.",
  "enrolled_at": "2026-11-21T08:53:59.032690"
}
```

---

### `GET /exams/student/face/status`
Retrieves whether the student has registered a reference face photo.

- **Authentication**: Bearer Token (Student)
- **Response** (HTTP 200):
```json
{
  "face_registered": true,
  "face_registered_at": "2026-11-21T08:53:59.032690",
  "has_reference_image": true
}
```

---

### `POST /exams/student/face/verify`
Compares a live webcam frame against the candidate's enrolled reference face.

- **Authentication**: Bearer Token (Student)
- **Request Body**:
```json
{
  "face_image": "data:image/jpeg;base64,...",
  "attempt_id": 19,
  "exam_id": 23,
  "landmarks": [ ... ]
}
```
- **Response** (HTTP 200):
```json
{
  "verified": true,
  "confidence": 0.78,
  "match_percentage": 78.0,
  "method": "normalized_luminance_and_histogram",
  "details": "Candidate identity match score: 78.0% (Threshold: 70%)."
}
```

---

## 2. Proctoring Telemetry & Violation Reporting

### `POST /exams/student/attempts/{attempt_id}/proctoring-event`
Logs telemetry incidents (tab switches, multiple faces, no face, head turn) and evaluates whether violation thresholds have been breached.

- **Authentication**: Bearer Token (Student)
- **Request Body**:
```json
{
  "event_type": "Tab Switch / Window Focus Lost",
  "violation_category": "tab_switch",
  "severity": "high",
  "details": "Candidate switched browser tab, minimized window, or lost focus. (Violation #1)"
}
```
- **Response** (HTTP 200):
```json
{
  "status": "logged",
  "incident_id": 142,
  "event_type": "Tab Switch / Window Focus Lost",
  "tab_switch_count": 1,
  "max_tab_switches": 3,
  "multiple_face_violations": 0,
  "max_multiple_face_violations": 3,
  "no_face_violations": 0,
  "max_no_face_violations": 3,
  "identity_violations": 0,
  "max_identity_violations": 2,
  "total_violations": 1,
  "threshold_exceeded": false,
  "auto_submit_required": false,
  "trigger_reason": null
}
```

---

## 3. Centralized Examination Submission

### `POST /exams/student/attempts/{attempt_id}/submit`
Idempotent submission endpoint for both candidate manual submission and automatic violation/timer triggers.

- **Authentication**: Bearer Token (Student)
- **Request Body**:
```json
{
  "answers": [
    {
      "question_id": 101,
      "answer_text": "Page Visibility API"
    }
  ],
  "auto_submitted": true,
  "reason": "tab_switch_limit_exceeded",
  "violation_category": "tab_switch",
  "final_violations": {
    "tab_switches": 3,
    "multiple_faces": 0,
    "no_face": 0
  }
}
```
- **Response** (HTTP 200):
```json
{
  "message": "Examination submitted successfully!",
  "attempt_id": 19,
  "exam_title": "M3 Advanced Automated Proctoring Benchmark",
  "score": 10.0,
  "total_marks": 20.0,
  "passing_marks": 10.0,
  "passed": true,
  "percentage": 50.0,
  "status": "evaluated",
  "auto_submitted": true,
  "auto_submission_reason": "tab_switch_limit_exceeded",
  "tab_switch_count": 3,
  "multiple_face_violations": 0,
  "no_face_violations": 0,
  "identity_violations": 0,
  "total_violations": 3
}
```

*Subsequent calls with the same `attempt_id` return the existing submission data idempotently without altering scores.*

---

## 4. Teacher Proctoring Management & Reporting

### `PUT /exams/teacher/{exam_id}/proctoring-settings`
Updates proctoring configuration and violation thresholds for an examination.

- **Authentication**: Bearer Token (Teacher)
- **Request Body**:
```json
{
  "enable_tab_switch_monitoring": true,
  "max_tab_switches": 3,
  "enable_multiple_face_detection": true,
  "max_multiple_face_violations": 3,
  "enable_no_face_detection": true,
  "max_no_face_violations": 3,
  "enable_identity_verification": true,
  "max_identity_violations": 2,
  "enable_auto_submission": true,
  "warning_grace_period_seconds": 4,
  "face_detection_confidence": 0.75
}
```
- **Response** (HTTP 200):
```json
{
  "message": "Proctoring settings updated successfully",
  "exam_id": 23,
  "proctoring_settings": { ... }
}
```

---

### `GET /exams/teacher/{exam_id}/proctoring-report`
Retrieves comprehensive proctoring audit statistics and per-candidate timelines.

- **Authentication**: Bearer Token (Teacher)
- **Response** (HTTP 200):
```json
{
  "exam_id": 23,
  "exam_title": "M3 Advanced Automated Proctoring Benchmark",
  "subject": "Cybersecurity & Autonomous Telemetry",
  "total_attempts": 1,
  "total_auto_submitted": 1,
  "total_flagged_violations": 7,
  "proctoring_settings": { ... },
  "candidates": [
    {
      "attempt_id": 19,
      "student_name": "Gova Student",
      "student_email": "gova@123gmail.com",
      "roll_number": "STU-102",
      "class_year": "3rd Year",
      "score": 10.0,
      "total_marks": 20.0,
      "status": "evaluated",
      "tab_switch_count": 3,
      "multiple_face_violations": 3,
      "no_face_violations": 0,
      "identity_verification_status": "verified",
      "identity_match_score": 0.78,
      "auto_submitted": true,
      "auto_submission_reason": "tab_switch_limit_exceeded",
      "total_violations": 6,
      "timeline": [
        {
          "id": 140,
          "time": "08:54:10",
          "timestamp": "2026-11-21T08:54:10.123456",
          "event": "Tab Switch / Window Focus Lost",
          "severity": "critical",
          "count": 3,
          "details": "Candidate switched browser tab (Violation #3)"
        }
      ],
      "has_reference_face": true,
      "reference_face_image": "data:image/jpeg;base64,...",
      "captured_face_image": "data:image/jpeg;base64,..."
    }
  ]
}
```

---

### `GET /exams/teacher/{exam_id}/submissions/{attempt_id}`
Returns complete candidate submission detail, answers, question breakdown, and full proctoring timeline.

- **Authentication**: Bearer Token (Teacher)
- **Response** (HTTP 200): Contains full candidate metadata, `proctoring_events` timeline list, and biometric comparison images.
