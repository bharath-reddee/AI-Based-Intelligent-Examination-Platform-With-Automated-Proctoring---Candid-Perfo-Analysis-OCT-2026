# Milestone 3 — Local Setup & Deployment Guide

This guide walks through setting up and running **Milestone 3** on a Windows environment.

---

## 1. Prerequisites

- **Node.js**: v18.0.0 or higher
- **Python**: v3.10 to v3.14
- **Database**: PostgreSQL (Neon Serverless PostgreSQL or local PostgreSQL instance)
- **Webcam**: Standard USB or integrated webcam for browser face detection and biometric verification

---

## 2. Environment Configuration

### Backend `.env`
Ensure `Milestone 3/backend/.env` exists and contains the required configurations:

```env
# Neon PostgreSQL Connection String
DATABASE_URL=postgresql://neondb_owner:npg_g09BwuyXQYjH@ep-fancy-meadow-a1z305p4-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require

# JWT Authentication
SECRET_KEY=YOUR_SECURE_RANDOM_SECRET_KEY
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=1440

# AI Provider (Google Gemini)
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-1.5-flash

# Redis (Optional - In-Memory fallback activates automatically if unreachable)
REDIS_URL=redis://127.0.0.1:6379/0
```

### Frontend `.env`
Ensure `Milestone 3/frontend/.env` is configured:

```env
VITE_API_URL=http://localhost:8000
```

---

## 3. Database Migration

The database schema includes new Milestone 3 columns across `Student`, `Exam`, `ExamAttempt`, and `ProctoringEvent`.
Run the migration script to verify or apply schema adjustments:

```powershell
cd "Milestone 3\backend"
& "venv\Scripts\python.exe" scripts/migrate_milestone3_proctoring.py
```

Expected output:
```
========================================================================
  MIGRATING MILESTONE 3 ADVANCED PROCTORING SCHEMA TO DATABASE
========================================================================
...
[MIGRATION SUCCESS] Milestone 3 database schema migrated successfully!
```

---

## 4. Running the Platform

### Terminal 1: Backend API (FastAPI)
```powershell
cd "c:\Users\Sunil\OneDrive\Desktop\AI-Based-Intelligent-Examination-Platform-With-Automated-Proctoring---Candid-Perfo-Analysis-OCT-2026\Milestone 3\backend"
& "venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
The FastAPI interactive documentation will be available at:
- Swagger UI: [http://localhost:8000/docs](http://localhost:8000/docs)
- ReDoc: [http://localhost:8000/redoc](http://localhost:8000/redoc)

### Terminal 2: Frontend Client (Vite + React)
```powershell
cd "c:\Users\Sunil\OneDrive\Desktop\AI-Based-Intelligent-Examination-Platform-With-Automated-Proctoring---Candid-Perfo-Analysis-OCT-2026\Milestone 3\frontend"
npm run dev
```
The application will launch at [http://localhost:5173](http://localhost:5173).

---

## 5. Verification & Testing

To run the automated 14-point test suite validating all proctoring, biometric verification, and auto-submission mechanisms:

```powershell
cd "c:\Users\Sunil\OneDrive\Desktop\AI-Based-Intelligent-Examination-Platform-With-Automated-Proctoring---Candid-Perfo-Analysis-OCT-2026\Milestone 3\backend"
& "venv\Scripts\python.exe" scripts/test_milestone3_proctoring_suite.py
```

To run frontend production build validation:
```powershell
cd "c:\Users\Sunil\OneDrive\Desktop\AI-Based-Intelligent-Examination-Platform-With-Automated-Proctoring---Candid-Perfo-Analysis-OCT-2026\Milestone 3\frontend"
npm run build
```

---

## 6. Default Test Accounts

| Role | Email | Password | Status |
|------|-------|----------|--------|
| **Teacher** | `bharathreddee11@gmail.com` | `Teacher@123` | Approved |
| **Student** | `gova@123gmail.com` | `Student@123` | Approved |
| **Admin** | `admin@platform.edu` | `Admin@123` | Approved |
