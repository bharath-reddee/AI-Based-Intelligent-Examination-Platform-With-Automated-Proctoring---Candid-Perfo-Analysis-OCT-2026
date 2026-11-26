import sys
import os
import io
import json
import base64
from datetime import datetime

# Set backend on path
backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from PIL import Image, ImageDraw

from database import Base, get_db
import models
import schemas
from services.auth_service import create_access_token, hash_password
from services.face_service import (
    decode_base64_image,
    calculate_landmark_geometry_metrics,
    compare_facial_geometry,
    compare_face_images,
)
from main import app

# Set up clean in-memory database for isolated offline testing
engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
Base.metadata.create_all(engine)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)

def create_synthetic_face_image(primary_color=(200, 160, 130), eye_offset=0):
    """Creates a deterministic synthetic face bitmap in Base64 Data URI."""
    img = Image.new("RGB", (128, 128), color=(240, 240, 240))
    draw = ImageDraw.Draw(img)
    # Face oval
    draw.ellipse([24, 16, 104, 112], fill=primary_color, outline=(100, 70, 50))
    # Eyes
    draw.ellipse([40 + eye_offset, 48, 52 + eye_offset, 58], fill=(40, 40, 60))
    draw.ellipse([76 + eye_offset, 48, 88 + eye_offset, 58], fill=(40, 40, 60))
    # Nose
    draw.polygon([(64, 58), (58, 76), (70, 76)], fill=(180, 130, 100))
    # Mouth
    draw.arc([48, 80, 80, 96], start=0, end=180, fill=(150, 50, 50), width=3)
    
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()

def create_synthetic_landmarks(eye_span=0.30, face_height=0.45):
    """Generates standard MediaPipe 468 landmark coordinates."""
    lms = [{"x": 0.5, "y": 0.5, "z": 0.0} for _ in range(468)]
    lms[33] = {"x": 0.5 - eye_span / 2, "y": 0.45, "z": 0.0}   # left eye
    lms[263] = {"x": 0.5 + eye_span / 2, "y": 0.45, "z": 0.0}  # right eye
    lms[1] = {"x": 0.5, "y": 0.55, "z": 0.05}                  # nose tip
    lms[152] = {"x": 0.5, "y": 0.45 + face_height, "z": 0.0}  # chin
    lms[61] = {"x": 0.40, "y": 0.70, "z": 0.0}                 # mouth left
    lms[291] = {"x": 0.60, "y": 0.70, "z": 0.0}                # mouth right
    lms[234] = {"x": 0.22, "y": 0.50, "z": -0.05}              # left temple
    lms[454] = {"x": 0.78, "y": 0.50, "z": -0.05}              # right temple
    return lms

def run_tests():
    print("=" * 80)
    print(" MILESTONE 3: COMPREHENSIVE FACIAL ENROLLMENT & MEDIAPIPE AUDIT TEST SUITE")
    print("=" * 80)

    db = TestingSessionLocal()
    
    # Setup test entities
    teacher = models.Teacher(
        first_name="Dr.",
        last_name="Proctor",
        email="dr.proctor@university.edu",
        institute="Engineering Faculty",
        department="Computer Science",
        password=hash_password("Secret123!"),
        approval_status="approved",
        is_active=True,
    )
    student1 = models.Student(
        first_name="Alice",
        last_name="Candidate",
        email="alice.candidate@student.edu",
        institute="Engineering Faculty",
        roll_number="CS-2026-001",
        class_year="4th Year",
        password=hash_password("StudentPass123!"),
        approval_status="approved",
        is_active=True,
        face_registered=False,
    )
    db.add(teacher)
    db.add(student1)
    db.commit()

    student_token = create_access_token(data={"sub": student1.email, "role": "student"})
    s_headers = {"Authorization": f"Bearer {student_token}"}

    exam = models.Exam(
        title="Automated Proctoring AI Benchmark",
        subject="Computer Vision",
        duration_minutes=30,
        total_marks=50,
        passing_marks=25,
        ai_proctoring_enabled=True,
        enable_identity_verification=True,
        face_detection_confidence=0.70,
        teacher_email=teacher.email,
    )
    db.add(exam)
    db.commit()
    db.refresh(exam)

    face_alice_ref = create_synthetic_face_image((210, 165, 135))
    face_alice_live = create_synthetic_face_image((208, 163, 133)) # very similar live probe
    face_impostor = create_synthetic_face_image((120, 80, 60), eye_offset=8) # completely different face

    lms_alice_ref = create_synthetic_landmarks(eye_span=0.30, face_height=0.45)
    lms_alice_live = create_synthetic_landmarks(eye_span=0.298, face_height=0.452)
    lms_impostor = create_synthetic_landmarks(eye_span=0.20, face_height=0.60)

    # -------------------------------------------------------------
    # Scenario 1: First-time candidate with NO enrolled face
    # -------------------------------------------------------------
    print("\n[Scenario 1] Testing first-time candidate status (no enrolled face)...")
    res1 = client.get("/exams/student/face/status", headers=s_headers)
    assert res1.status_code == 200, f"Failed: {res1.text}"
    data1 = res1.json()
    assert data1["face_registered"] is False
    assert data1["has_reference_image"] is False
    print("  -> Status correctly reports candidate has NO registered reference face.")

    # -------------------------------------------------------------
    # Scenario 2: Enroll reference face successfully
    # -------------------------------------------------------------
    print("\n[Scenario 2] Enrolling candidate reference face...")
    enroll_payload = {
        "face_image": face_alice_ref,
        "landmarks": lms_alice_ref,
        "re_enroll": False,
    }
    res2 = client.post("/exams/student/face/enroll", json=enroll_payload, headers=s_headers)
    assert res2.status_code == 200, f"Enroll failed: {res2.text}"
    data2 = res2.json()
    assert data2["face_registered"] is True
    assert data2["status"] == "success"
    print(f"  -> Reference face registered successfully at: {data2['enrolled_at']}")

    # -------------------------------------------------------------
    # Scenario 3: Prevent accidental duplicate enrollment
    # -------------------------------------------------------------
    print("\n[Scenario 3] Testing duplicate enrollment prevention...")
    res3 = client.post("/exams/student/face/enroll", json=enroll_payload, headers=s_headers)
    assert res3.status_code == 200
    data3 = res3.json()
    assert data3["status"] == "already_enrolled"
    print("  -> Accidental duplicate enrollment was safely prevented.")

    # -------------------------------------------------------------
    # Scenario 4: Reject invalid / corrupted face image
    # -------------------------------------------------------------
    print("\n[Scenario 4] Testing rejection of corrupted face image data...")
    corrupt_payload = {
        "face_image": "data:image/jpeg;base64,not_a_valid_image_payload_data_string_content_at_all!",
        "re_enroll": True,
    }
    res4 = client.post("/exams/student/face/enroll", json=corrupt_payload, headers=s_headers)
    assert res4.status_code == 400, f"Expected 400 Bad Request, got {res4.status_code}"
    print("  -> Corrupted face image was rejected with HTTP 400 Bad Request.")

    # -------------------------------------------------------------
    # Scenario 5: Candidate status after enrollment (persistence check)
    # -------------------------------------------------------------
    print("\n[Scenario 5] Checking face status after successful enrollment...")
    res5 = client.get("/exams/student/face/status", headers=s_headers)
    assert res5.status_code == 200
    data5 = res5.json()
    assert data5["face_registered"] is True
    assert data5["has_reference_image"] is True
    print("  -> Enrollment persisted correctly in the candidate profile.")

    # -------------------------------------------------------------
    # Scenario 6: Candidate with valid live face match
    # -------------------------------------------------------------
    print("\n[Scenario 6] Verifying matching live candidate face...")
    verify_match_payload = {
        "face_image": face_alice_live,
        "landmarks": lms_alice_live,
        "exam_id": exam.id,
    }
    res6 = client.post("/exams/student/face/verify", json=verify_match_payload, headers=s_headers)
    assert res6.status_code == 200
    data6 = res6.json()
    assert data6["verified"] is True, f"Expected match, got: {data6}"
    print(f"  -> Live face MATCH VERIFIED. Confidence: {data6['match_percentage']}% ({data6['method']})")

    # -------------------------------------------------------------
    # Scenario 7: Candidate with different face (impostor check)
    # -------------------------------------------------------------
    print("\n[Scenario 7] Verifying mismatch on different live face (impostor)...")
    verify_diff_payload = {
        "face_image": face_impostor,
        "landmarks": lms_impostor,
        "exam_id": exam.id,
    }
    res7 = client.post("/exams/student/face/verify", json=verify_diff_payload, headers=s_headers)
    assert res7.status_code == 200
    data7 = res7.json()
    assert data7["verified"] is False, f"Expected mismatch, got: {data7}"
    print(f"  -> Impostor MISMATCH DETECTED. Score: {data7['match_percentage']}% (Required >= {int(exam.face_detection_confidence * 100)}%)")

    # -------------------------------------------------------------
    # Scenario 8: Attempt linking & Proctoring Incident Logging
    # -------------------------------------------------------------
    print("\n[Scenario 8] Verifying attempt identity verification & incident audit...")
    attempt = models.ExamAttempt(
        exam_id=exam.id,
        student_email=student1.email,
        status="in_progress",
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)

    verify_attempt_payload = {
        "face_image": face_impostor,
        "landmarks": lms_impostor,
        "attempt_id": attempt.id,
        "exam_id": exam.id,
    }
    res8 = client.post("/exams/student/face/verify", json=verify_attempt_payload, headers=s_headers)
    assert res8.status_code == 200
    db.refresh(attempt)
    assert attempt.identity_verification_status == "mismatch"
    assert attempt.identity_violations == 1
    
    incident = db.query(models.ProctoringEvent).filter(models.ProctoringEvent.attempt_id == attempt.id).first()
    assert incident is not None
    assert incident.event_type == "identity_mismatch"
    assert incident.severity == "high"
    print(f"  -> Identity violation properly recorded: {incident.details}")

    # -------------------------------------------------------------
    # Scenario 9: MediaPipe WASM asset syntax & integrity audit
    # -------------------------------------------------------------
    print("\n[Scenario 9] Verifying MediaPipe WASM loader assets...")
    wasm_dir = os.path.join(backend_dir, "..", "frontend", "public", "wasm")
    dist_wasm_dir = os.path.join(backend_dir, "..", "frontend", "dist", "wasm")
    for d in [wasm_dir, dist_wasm_dir]:
        for name in ["vision_wasm_internal.js", "vision_wasm_nosimd_internal.js"]:
            p = os.path.join(d, name)
            assert os.path.exists(p), f"Missing: {p}"
            with open(p, "r", encoding="utf-8") as f:
                content = f.read()
            # Ensure the corrupted syntax error line is NOT present
            assert "moduleArg = )" not in content, f"Corrupted syntax found in {p}!"
            assert "ModuleFactory" in content
    print("  -> MediaPipe WASM loaders in public/ and dist/ verified clean and intact.")

    # -------------------------------------------------------------
    # Scenario 10: Model bundle integrity check
    # -------------------------------------------------------------
    print("\n[Scenario 10] Verifying face_landmarker.task model bundle...")
    import zipfile
    model_path = os.path.join(backend_dir, "..", "frontend", "public", "models", "face_landmarker.task")
    assert os.path.exists(model_path)
    with zipfile.ZipFile(model_path) as z:
        files = z.namelist()
        assert "face_detector.tflite" in files
        assert "face_landmarks_detector.tflite" in files
    print(f"  -> FaceLandmarker model task bundle verified valid (contained: {files})")

    print("\n" + "=" * 80)
    print(" ALL 10 AUDIT & VERIFICATION SCENARIOS PASSED SUCCESSFULLY (100%)")
    print("=" * 80)

if __name__ == "__main__":
    run_tests()
