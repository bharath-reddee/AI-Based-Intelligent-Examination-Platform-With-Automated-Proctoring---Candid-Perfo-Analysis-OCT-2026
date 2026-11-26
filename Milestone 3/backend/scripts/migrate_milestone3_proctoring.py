import os
import sys
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, text, inspect

CURRENT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = CURRENT_DIR.parent
ENV_PATH = BACKEND_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH)

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise ValueError("DATABASE_URL not set in .env")

engine = create_engine(DATABASE_URL)

def run_migration():
    print("Applying Milestone 3 Advanced Proctoring Schema Migration...")
    with engine.begin() as conn:
        print("1. Updating 'Student' table for face enrollment...")
        conn.execute(text('ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS reference_face_image TEXT;'))
        conn.execute(text('ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS face_registered BOOLEAN DEFAULT FALSE;'))
        conn.execute(text('ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS face_registered_at TIMESTAMP;'))

        print("2. Updating 'exams' table for teacher proctoring configuration...")
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS enable_tab_switch_monitoring BOOLEAN DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS enable_multiple_face_detection BOOLEAN DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS max_multiple_face_violations INTEGER DEFAULT 3;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS enable_no_face_detection BOOLEAN DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS max_no_face_violations INTEGER DEFAULT 3;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS enable_identity_verification BOOLEAN DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS max_identity_violations INTEGER DEFAULT 3;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS enable_auto_submission BOOLEAN DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS warning_grace_period_seconds INTEGER DEFAULT 3;"))
        conn.execute(text("ALTER TABLE exams ADD COLUMN IF NOT EXISTS face_detection_confidence FLOAT DEFAULT 0.50;"))

        print("3. Updating 'exam_attempts' table for violation tracking & auto-submission...")
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS multiple_face_violations INTEGER DEFAULT 0;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS no_face_violations INTEGER DEFAULT 0;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS identity_violations INTEGER DEFAULT 0;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS identity_verification_status VARCHAR(50) DEFAULT 'unverified';"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS identity_match_score FLOAT;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS captured_face_image TEXT;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS auto_submitted BOOLEAN DEFAULT FALSE;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS auto_submission_reason TEXT;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS total_violations INTEGER DEFAULT 0;"))
        conn.execute(text("ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS violation_history JSON;"))

        print("4. Updating 'proctoring_events' table...")
        conn.execute(text("ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS violation_count INTEGER DEFAULT 0;"))

    print("\n[SUCCESS] Milestone 3 Schema Migration applied successfully!")

    insp = inspect(engine)
    print("\nVerified columns for 'exams':", [c["name"] for c in insp.get_columns("exams") if "face" in c["name"] or "tab" in c["name"] or "auto" in c["name"]])
    print("Verified columns for 'exam_attempts':", [c["name"] for c in insp.get_columns("exam_attempts") if "face" in c["name"] or "tab" in c["name"] or "auto" in c["name"] or "violation" in c["name"] or "identity" in c["name"]])

if __name__ == "__main__":
    run_migration()
