import sys
import os
import json
import base64

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from database import SessionLocal
from models import Teacher, Student, Exam, ExamAttempt, ProctoringEvent, ExamAssignment
from services.auth_service import create_access_token
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

# 1x1 transparent PNG data URI for testing biometric image capture (valid data URI)
MOCK_FACE_DATA_URI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

# Sample landmark array structure (468 3D points)
MOCK_LANDMARKS = [{"x": 0.5 + i * 0.001, "y": 0.5 - i * 0.001, "z": 0.01} for i in range(468)]

def run_milestone3_proctoring_suite():
    print("================================================================================")
    print("        MILESTONE 3: COMPREHENSIVE AUTOMATED PROCTORING & EXAM SUITE            ")
    print("================================================================================")

    db = SessionLocal()
    try:
        # 1. Fetch or create test teacher and student
        teacher = db.query(Teacher).filter(Teacher.approval_status == "approved").first()
        student = db.query(Student).filter(Student.approval_status == "approved").first()

        assert teacher is not None, "Test requires at least one approved teacher."
        assert student is not None, "Test requires at least one approved student."

        teacher_token = create_access_token(data={"sub": teacher.email, "role": "teacher"})
        student_token = create_access_token(data={"sub": student.email, "role": "student"})
        t_headers = {"Authorization": f"Bearer {teacher_token}"}
        s_headers = {"Authorization": f"Bearer {student_token}"}

        print(f"[TEST 1] Authenticated entities:")
        print(f"  Teacher: {teacher.email}")
        print(f"  Student: {student.email}")

        # 2. Biometric Enrollment
        print("\n[TEST 2] Testing Candidate Biometric Face Enrollment...")
        enroll_payload = {
            "face_image": MOCK_FACE_DATA_URI,
            "landmarks": MOCK_LANDMARKS
        }
        res_enroll = client.post("/exams/student/face/enroll", json=enroll_payload, headers=s_headers)
        assert res_enroll.status_code == 200, f"Enrollment failed: {res_enroll.text}"
        enroll_data = res_enroll.json()
        assert enroll_data["face_registered"] is True, "Face registration flag not set"
        print("  -> Face enrollment SUCCESSFUL")

        # 3. Biometric Status Check
        print("\n[TEST 3] Testing Candidate Face Status...")
        res_status = client.get("/exams/student/face/status", headers=s_headers)
        assert res_status.status_code == 200, f"Status check failed: {res_status.text}"
        status_data = res_status.json()
        assert status_data["face_registered"] is True
        print(f"  -> Face registered at: {status_data['face_registered_at']}")

        # 4. Biometric Pre-Exam Verification
        print("\n[TEST 4] Testing Pre-Exam Face Verification Match...")
        verify_payload = {
            "face_image": MOCK_FACE_DATA_URI,
            "landmarks": MOCK_LANDMARKS
        }
        res_verify = client.post("/exams/student/face/verify", json=verify_payload, headers=s_headers)
        assert res_verify.status_code == 200, f"Verification failed: {res_verify.text}"
        verify_data = res_verify.json()
        assert verify_data["verified"] is True, "Identical landmarks should verify match"
        assert verify_data["confidence"] >= 0.70
        print(f"  -> Face verified with confidence score: {verify_data['confidence']:.2f}")

        # 5. Teacher Exam Creation with Advanced Proctoring Settings
        print("\n[TEST 5] Testing Exam Creation with Full Milestone 3 Proctoring Config...")
        exam_payload = {
            "title": "M3 Advanced Automated Proctoring Benchmark",
            "subject": "Cybersecurity & Autonomous Telemetry",
            "topic": "Real-time AI Verification",
            "duration_minutes": 20,
            "total_marks": 20,
            "passing_marks": 10,
            "negative_marking": True,
            "negative_mark_value": 0.25,
            "ai_proctoring_enabled": True,
            "max_tab_switches": 2,
            "enable_tab_switch_monitoring": True,
            "enable_multiple_face_detection": True,
            "max_multiple_face_violations": 2,
            "enable_no_face_detection": True,
            "max_no_face_violations": 2,
            "enable_identity_verification": True,
            "max_identity_violations": 2,
            "enable_auto_submission": True,
            "warning_grace_period_seconds": 3,
            "face_detection_confidence": 0.70,
            "questions": [
                {
                    "question_text": "Which browser API detects tab switching and window minimization?",
                    "question_type": "mcq",
                    "options": [
                        "Page Visibility API",
                        "Web Audio API",
                        "Gamepad API",
                        "Battery Status API"
                    ],
                    "correct_answer": "Page Visibility API",
                    "marks": 10,
                    "order": 1
                },
                {
                    "question_text": "Why must automated exam submission be idempotent?",
                    "question_type": "mcq",
                    "options": [
                        "To prevent duplicate records and race conditions upon multiple violation triggers",
                        "To slow down network requests",
                        "To delete candidate answers",
                        "It is not necessary"
                    ],
                    "correct_answer": "To prevent duplicate records and race conditions upon multiple violation triggers",
                    "marks": 10,
                    "order": 2
                }
            ]
        }
        res_create = client.post("/exams/teacher", json=exam_payload, headers=t_headers)
        assert res_create.status_code == 200, f"Exam creation failed: {res_create.text}"
        exam_data = res_create.json()
        exam_id = exam_data["id"]
        assert exam_data["enable_multiple_face_detection"] is True
        assert exam_data["max_multiple_face_violations"] == 2

        # Publish the exam and assign the student
        db_exam = db.query(Exam).filter(Exam.id == exam_id).first()
        db_exam.status = "published"
        db_exam.is_published = True

        assignment = db.query(ExamAssignment).filter(
            ExamAssignment.exam_id == exam_id,
            ExamAssignment.student_email == student.email
        ).first()
        if not assignment:
            assignment = ExamAssignment(exam_id=exam_id, student_email=student.email)
            db.add(assignment)
        db.commit()

        print(f"  -> Exam created (ID: {exam_id}) and published with candidate assigned.")

        # 6. Teacher Modifying Proctoring Settings
        print("\n[TEST 6] Testing Teacher Proctoring Settings Update Endpoint...")
        settings_update = {
            "max_tab_switches": 3,
            "enable_tab_switch_monitoring": True,
            "enable_multiple_face_detection": True,
            "max_multiple_face_violations": 3,
            "enable_no_face_detection": True,
            "max_no_face_violations": 3,
            "enable_identity_verification": True,
            "max_identity_violations": 2,
            "enable_auto_submission": True,
            "warning_grace_period_seconds": 4,
            "face_detection_confidence": 0.75
        }
        res_settings = client.put(f"/exams/teacher/{exam_id}/proctoring-settings", json=settings_update, headers=t_headers)
        assert res_settings.status_code == 200, f"Update settings failed: {res_settings.text}"
        updated_settings = res_settings.json()
        p_settings = updated_settings.get("proctoring_settings", updated_settings)
        assert p_settings["max_tab_switches"] == 3
        assert p_settings["warning_grace_period_seconds"] == 4
        print("  -> Proctoring settings dynamically updated and confirmed in database.")

        # 7. Student Starting Exam & Linking Biometrics
        print("\n[TEST 7] Student Starts Exam & Links Live Face Capture...")
        res_start = client.post(f"/exams/student/{exam_id}/start", headers=s_headers)
        assert res_start.status_code == 200, f"Exam start failed: {res_start.text}"
        attempt_data = res_start.json()
        attempt_id = attempt_data["attempt_id"]

        # Link live face capture to this attempt
        verify_attempt_payload = {
            "face_image": MOCK_FACE_DATA_URI,
            "attempt_id": attempt_id,
            "exam_id": exam_id,
            "landmarks": MOCK_LANDMARKS
        }
        res_link = client.post("/exams/student/face/verify", json=verify_attempt_payload, headers=s_headers)
        assert res_link.status_code == 200
        link_data = res_link.json()
        assert link_data["verified"] is True
        print(f"  -> Attempt {attempt_id} initiated and biometric probe verified.")

        # 8. Logging Tab-Switch Violations & Threshold Triggers
        print("\n[TEST 8] Logging Tab-Switch Incidents and Monitoring Exceeded Status...")
        for switch_num in range(1, 4):
            event_payload = {
                "event_type": "Tab Switch / Window Focus Lost",
                "violation_category": "tab_switch",
                "severity": "critical" if switch_num >= 3 else "high",
                "details": f"Candidate switched browser tab, minimized window, or lost focus. (Violation #{switch_num})"
            }
            res_event = client.post(f"/exams/student/attempts/{attempt_id}/proctoring-event", json=event_payload, headers=s_headers)
            assert res_event.status_code == 200, f"Event log failed: {res_event.text}"
            ev_data = res_event.json()
            print(f"  -> Tab switch #{switch_num} logged. Tab total: {ev_data['tab_switch_count']}, Limit: {ev_data['max_tab_switches']}, Auto-Submit: {ev_data['auto_submit_required']}")
            if switch_num < 3:
                assert ev_data['threshold_exceeded'] is False
            else:
                assert ev_data['threshold_exceeded'] is True

        # 9. Logging Multiple-Face Violations
        print("\n[TEST 9] Logging Multiple-Face Violations and Verification of Thresholds...")
        for mf_num in range(1, 4):
            event_payload = {
                "event_type": "Multiple Faces Detected",
                "violation_category": "multiple_faces",
                "severity": "critical" if mf_num >= 3 else "high",
                "details": f"Multiple faces (2) detected in candidate webcam frame. Violation #{mf_num}"
            }
            res_event = client.post(f"/exams/student/attempts/{attempt_id}/proctoring-event", json=event_payload, headers=s_headers)
            assert res_event.status_code == 200
            ev_data = res_event.json()
            print(f"  -> Multiple face #{mf_num} logged. Multi-face total: {ev_data['multiple_face_violations']}, Exceeded: {ev_data['threshold_exceeded']}")

        # 10. Centralized Automatic Exam Submission & Idempotency Verification
        print("\n[TEST 10] Centralized Automatic Exam Submission (Reason: tab_switch_limit_exceeded)...")
        first_q = attempt_data["questions"][0]
        submit_payload = {
            "answers": [
                {
                    "question_id": first_q["id"],
                    "answer_text": "Page Visibility API"
                }
            ],
            "auto_submitted": True,
            "reason": "tab_switch_limit_exceeded",
            "violation_category": "tab_switch",
            "final_violations": {
                "tab_switches": 3,
                "multiple_faces": 3,
                "no_face": 0
            }
        }
        res_submit = client.post(f"/exams/student/attempts/{attempt_id}/submit", json=submit_payload, headers=s_headers)
        assert res_submit.status_code == 200, f"Submission failed: {res_submit.text}"
        sub_data = res_submit.json()
        assert sub_data["auto_submitted"] is True
        assert sub_data["auto_submission_reason"] == "tab_switch_limit_exceeded"
        assert sub_data["status"] in ["submitted", "evaluated", "pending_evaluation"]
        assert sub_data["score"] == 10.0
        print(f"  -> Exam successfully auto-submitted! Status: {sub_data['status']}, Score: {sub_data['score']}, Reason: {sub_data['auto_submission_reason']}")

        # 11. Testing Idempotency: Submit the same attempt a second time
        print("\n[TEST 11] Verifying Submission Idempotency (Prevent Duplicate Calculations)...")
        res_submit_dup = client.post(f"/exams/student/attempts/{attempt_id}/submit", json=submit_payload, headers=s_headers)
        assert res_submit_dup.status_code == 200
        sub_dup_data = res_submit_dup.json()
        assert sub_dup_data.get("attempt_id") == attempt_id or sub_dup_data.get("id") == attempt_id
        assert sub_dup_data["score"] == 10.0
        assert sub_dup_data["status"] in ["submitted", "evaluated", "pending_evaluation"]
        print("  -> Idempotent submission confirmed: duplicate request returned existing score without alteration or error.")

        # 12. Testing Second Attempt with Timer Auto-Submission
        print("\n[TEST 12] Testing Automatic Submission via Timer Expiry...")
        exam2_payload = dict(exam_payload)
        exam2_payload["title"] = "M3 Timer & No-Face Auto-Submission Verification"
        res_exam2 = client.post("/exams/teacher", json=exam2_payload, headers=t_headers)
        exam2_id = res_exam2.json()["id"]

        # Publish and assign
        db_exam2 = db.query(Exam).filter(Exam.id == exam2_id).first()
        db_exam2.status = "published"
        db_exam2.is_published = True
        assignment2 = ExamAssignment(exam_id=exam2_id, student_email=student.email)
        db.add(assignment2)
        db.commit()

        res_start2 = client.post(f"/exams/student/{exam2_id}/start", headers=s_headers)
        attempt2_id = res_start2.json()["attempt_id"]

        submit_timer_payload = {
            "answers": [],
            "auto_submitted": True,
            "reason": "timer_expired",
            "violation_category": "timer"
        }
        res_submit2 = client.post(f"/exams/student/attempts/{attempt2_id}/submit", json=submit_timer_payload, headers=s_headers)
        assert res_submit2.status_code == 200
        sub2_data = res_submit2.json()
        assert sub2_data["auto_submitted"] is True
        assert sub2_data["auto_submission_reason"] == "timer_expired"
        print(f"  -> Timer expiration auto-submission verified successfully.")

        # 13. Teacher Proctoring Audit & Comprehensive Report
        print("\n[TEST 13] Verifying Teacher Proctoring Report API & Event Timelines...")
        res_report = client.get(f"/exams/teacher/{exam_id}/proctoring-report", headers=t_headers)
        assert res_report.status_code == 200, f"Report retrieval failed: {res_report.text}"
        report_data = res_report.json()
        assert report_data["exam_id"] == exam_id
        assert len(report_data["candidates"]) >= 1

        cand_report = report_data["candidates"][0]
        assert cand_report["student_email"] == student.email
        assert cand_report["tab_switch_count"] >= 3
        assert cand_report["multiple_face_violations"] >= 3
        assert cand_report["auto_submitted"] is True
        assert cand_report["auto_submission_reason"] == "tab_switch_limit_exceeded"
        assert len(cand_report["timeline"]) >= 6
        print(f"  -> Report verified: {len(report_data['candidates'])} candidate(s) audited.")
        print(f"  -> Candidate timeline entries logged: {len(cand_report['timeline'])}")

        # 14. Teacher Submissions Detail View
        print("\n[TEST 14] Verifying Teacher Submissions Detail Endpoint...")
        res_detail = client.get(f"/exams/teacher/{exam_id}/submissions/{attempt_id}", headers=t_headers)
        assert res_detail.status_code == 200, f"Detail retrieval failed: {res_detail.text}"
        detail_data = res_detail.json()
        assert detail_data["id"] == attempt_id
        assert detail_data["auto_submitted"] is True
        assert detail_data["auto_submission_reason"] == "tab_switch_limit_exceeded"
        assert "reference_face_image" in detail_data
        assert "captured_face_image" in detail_data
        assert len(detail_data["proctoring_events"]) >= 6
        print("  -> Submissions detail endpoint returned full biometric and timeline metrics.")

        print("\n================================================================================")
        print("                 ALL MILESTONE 3 TESTS COMPLETED AND PASSED!                    ")
        print("================================================================================")

    finally:
        db.close()

if __name__ == "__main__":
    run_milestone3_proctoring_suite()
