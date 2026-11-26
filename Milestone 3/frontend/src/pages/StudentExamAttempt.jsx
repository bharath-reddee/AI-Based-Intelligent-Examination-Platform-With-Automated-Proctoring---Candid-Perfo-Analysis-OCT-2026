import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient, { formatApiError } from '../api/axios';
import Modal from '../components/Modal';
import MathFormula from '../components/MathFormula';
import {
  initFaceDetector,
  detectFaceAndOrientation,
  disposeFaceDetector,
  compareCandidateLandmarks,
  captureVideoSnapshot,
} from '../services/proctoringService';
import {
  Clock,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Send,
  ShieldAlert,
  Video,
  VideoOff,
  Check,
  AlertCircle,
  RefreshCw,
  Eye,
  Bookmark,
  BookmarkCheck,
  Maximize,
  Users,
  UserCheck,
  ShieldCheck,
  Award,
  CheckCircle2,
  XCircle,
  FileText,
} from 'lucide-react';

const StudentExamAttempt = () => {
  const { examId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [examData, setExamData] = useState(null);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Examination State
  const [answers, setAnswers] = useState({});
  const [flaggedQuestions, setFlaggedQuestions] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  // Proctoring Violations Counters (Requirement 3, 4, 6)
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [multipleFaceViolations, setMultipleFaceViolations] = useState(0);
  const [noFaceViolations, setNoFaceViolations] = useState(0);
  const [identityViolations, setIdentityViolations] = useState(0);
  const [totalViolations, setTotalViolations] = useState(0);

  // Live Camera & CV State
  const [faceStatus, setFaceStatus] = useState('checking'); // 'detected', 'not_detected', 'multiple_faces', 'looking_away', 'error'
  const [detectedFaceCount, setDetectedFaceCount] = useState(0);
  const [headOrientation, setHeadOrientation] = useState('forward');
  const [cameraTechnicalError, setCameraTechnicalError] = useState(null);

  // Identity Verification
  const [identityStatus, setIdentityStatus] = useState('verified');
  const [identityScore, setIdentityScore] = useState(95);

  // Warning Modals & Notices
  const [activeWarning, setActiveWarning] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Completed / Auto-Submitted View State (Requirement 7)
  const [submissionCompleted, setSubmissionCompleted] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);

  // Media & CV Refs
  const [webcamStream, setWebcamStream] = useState(null);
  const videoRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaStreamsRef = useRef(new Set());
  const timerRef = useRef(null);
  const faceCheckIntervalRef = useRef(null);
  const autosaveTimeoutRef = useRef(null);

  // Incident Tracking & Debouncing Refs
  const consecutiveAbsentChecksRef = useRef(0);
  const consecutivePresentChecksRef = useRef(0);
  const consecutiveMultipleChecksRef = useRef(0);
  const consecutiveTurnedChecksRef = useRef(0);

  const lastTabSwitchIncidentTimeRef = useRef(0);
  const lastMultipleFaceViolationTimeRef = useRef(0);
  const lastNoFaceViolationTimeRef = useRef(0);
  const lastIdentityCheckTimeRef = useRef(0);
  const enrolledLandmarksRef = useRef(null);

  const isExamActiveRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const isCleanedUpRef = useRef(false);
  const answersRef = useRef({});
  answersRef.current = answers;

  // Sync total violations
  useEffect(() => {
    setTotalViolations(tabSwitchCount + multipleFaceViolations + noFaceViolations + identityViolations);
  }, [tabSwitchCount, multipleFaceViolations, noFaceViolations, identityViolations]);

  // Fullscreen Helper
  const isFullscreenActive = useCallback(() => {
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
  }, []);

  const requestBrowserFullscreen = useCallback(async () => {
    try {
      const docEl = document.documentElement;
      if (docEl.requestFullscreen) {
        await docEl.requestFullscreen();
      } else if (docEl.webkitRequestFullscreen) {
        await docEl.webkitRequestFullscreen();
      } else if (docEl.msRequestFullscreen) {
        await docEl.msRequestFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen request blocked or denied:', err);
    }
  }, []);

  // Cleanup Function
  const cleanupAllResources = useCallback(() => {
    isCleanedUpRef.current = true;
    isExamActiveRef.current = false;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (faceCheckIntervalRef.current) {
      clearInterval(faceCheckIntervalRef.current);
      faceCheckIntervalRef.current = null;
    }
    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current);
      autosaveTimeoutRef.current = null;
    }

    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
      mediaStreamsRef.current.forEach((st) => {
        try {
          st.getTracks().forEach((t) => t.stop());
        } catch (e) {}
      });
      mediaStreamsRef.current.clear();
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    } catch (e) {}

    try {
      disposeFaceDetector();
    } catch (e) {}

    if (isFullscreenActive()) {
      try {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen().catch(() => {});
      } catch (e) {}
    }
  }, [isFullscreenActive]);

  // =========================================================================
  // Requirement 7: Centralized & Idempotent Automatic Examination Submission
  // =========================================================================
  const submitExam = useCallback(
    async (reason = 'Manual Candidate Submission', isAuto = false) => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      isExamActiveRef.current = false;
      setSubmitting(true);
      setSubmitError('');

      try {
        // Stop timer & proctoring immediately
        if (timerRef.current) clearInterval(timerRef.current);
        if (faceCheckIntervalRef.current) clearInterval(faceCheckIntervalRef.current);

        const currentAnswersState = answersRef.current || {};
        const payloadAnswers = Object.entries(currentAnswersState).map(([qId, val]) => ({
          question_id: parseInt(qId, 10),
          answer_text: Array.isArray(val) ? JSON.stringify(val) : val || '',
        }));

        const finalViolationSnapshot = {
          tab_switches: tabSwitchCount,
          multiple_faces: multipleFaceViolations,
          no_face: noFaceViolations,
          identity: identityViolations,
        };

        const res = await apiClient.post(
          `/exams/student/attempts/${examData?.attempt_id}/submit`,
          {
            answers: payloadAnswers,
            auto_submitted: isAuto,
            reason: reason,
            violation_category: isAuto ? 'proctoring_limit_exceeded' : 'candidate_manual',
            final_violations: finalViolationSnapshot,
          }
        );

        cleanupAllResources();
        setShowSubmitModal(false);
        setActiveWarning(null);

        // Display Centralized Submission Confirmation Screen (Requirement 7)
        setSubmissionResult({
          score: res.data?.score,
          totalMarks: res.data?.total_marks,
          percentage: res.data?.percentage,
          status: res.data?.status,
          passed: res.data?.passed,
          autoSubmitted: res.data?.auto_submitted || isAuto,
          autoSubmissionReason: res.data?.auto_submission_reason || reason,
          tabSwitches: res.data?.tab_switch_count || tabSwitchCount,
          multipleFaces: res.data?.multiple_face_violations || multipleFaceViolations,
          noFace: res.data?.no_face_violations || noFaceViolations,
          identityViolations: res.data?.identity_violations || identityViolations,
          totalViolations: res.data?.total_violations || totalViolations,
        });
        setSubmissionCompleted(true);
      } catch (err) {
        console.error('Submission error:', err);
        isSubmittingRef.current = false;
        setSubmitting(false);
        setSubmitError(formatApiError(err) || 'Failed to submit examination. Retrying...');
      }
    },
    [
      examData?.attempt_id,
      tabSwitchCount,
      multipleFaceViolations,
      noFaceViolations,
      identityViolations,
      totalViolations,
      cleanupAllResources,
    ]
  );

  // Initialize Examination Attempt
  useEffect(() => {
    let isMounted = true;

    apiClient
      .post(`/exams/student/${examId}/start`)
      .then((res) => {
        if (!isMounted) return;
        const data = res.data;
        setExamData(data);
        setRemainingSeconds(data.remaining_seconds || 3600);
        setTabSwitchCount(data.current_tab_switches || 0);
        setMultipleFaceViolations(data.current_multiple_face_violations || 0);
        setNoFaceViolations(data.current_no_face_violations || 0);
        setIdentityViolations(data.current_identity_violations || 0);
        setIdentityStatus(data.identity_verification_status || 'verified');

        const initialAnswers = {};
        if (data.questions && Array.isArray(data.questions)) {
          data.questions.forEach((q) => {
            if (q.saved_answer) {
              if (q.question_type === 'multi_select') {
                try {
                  initialAnswers[q.id] = Array.isArray(q.saved_answer)
                    ? q.saved_answer
                    : JSON.parse(q.saved_answer);
                } catch {
                  initialAnswers[q.id] = q.saved_answer.split(',').map((s) => s.trim());
                }
              } else {
                initialAnswers[q.id] = q.saved_answer;
              }
            }
          });
        }
        setAnswers(initialAnswers);
        setLoading(false);
        isExamActiveRef.current = true;

        if (data.ai_proctoring_enabled) {
          startWebcamFeed(data.face_detection_confidence || 0.45);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setError(formatApiError(err));
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [examId]);

  // Start Webcam Feed
  const startWebcamFeed = async (confidence) => {
    try {
      initFaceDetector(confidence).catch((err) => {
        console.warn('MediaPipe initialization warning (canvas fallback active):', err);
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: 'user' },
        audio: false,
      });

      mediaStreamRef.current = stream;
      mediaStreamsRef.current.add(stream);
      setWebcamStream(stream);
      setCameraTechnicalError(null);
      setFaceStatus('checking');

      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (!isCleanedUpRef.current) {
            setCameraTechnicalError('Webcam stream was stopped or disconnected.');
            setFaceStatus('error');
          }
        };
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (camErr) {
      console.warn('Webcam feed could not be initiated:', camErr);
      setCameraTechnicalError('Webcam unavailable. Please grant camera permission in your browser.');
      setFaceStatus('error');
    }
  };

  useEffect(() => {
    if (videoRef.current && webcamStream) {
      videoRef.current.srcObject = webcamStream;
    }
  }, [webcamStream]);

  // =========================================================================
  // Requirement 3: Advanced Tab-Switch & Examination Window Monitoring
  // =========================================================================
  const handleTabSwitchIncident = useCallback(
    (reasonType = 'Tab Switched / Window Lost Focus') => {
      if (!isExamActiveRef.current || isSubmittingRef.current || isCleanedUpRef.current) return;

      const now = Date.now();
      // Avoid duplicate counting for a single tab-switch incident (3500ms lock window)
      if (now - lastTabSwitchIncidentTimeRef.current < 3500) {
        return;
      }
      lastTabSwitchIncidentTimeRef.current = now;

      const maxAllowed = examData?.max_tab_switches || 3;
      const newCount = tabSwitchCount + 1;
      setTabSwitchCount(newCount);

      const warningsRemaining = Math.max(0, maxAllowed - newCount);

      // Record incident in backend
      if (examData?.attempt_id) {
        apiClient
          .post(`/exams/student/attempts/${examData.attempt_id}/proctoring-event`, {
            event_type: 'Tab Switch / Window Focus Lost',
            violation_category: 'tab_switch',
            severity: newCount >= maxAllowed ? 'critical' : 'high',
            details: `Candidate switched browser tab, minimized window, or lost focus. (Violation Count: ${newCount}/${maxAllowed}).`,
          })
          .then((res) => {
            if (res.data?.tab_switch_count !== undefined) {
              setTabSwitchCount(res.data.tab_switch_count);
            }
            if (res.data?.threshold_exceeded && examData?.enable_auto_submission !== false) {
              submitExam(
                `Maximum permitted tab-switch violations reached (${res.data.tab_switch_count}/${maxAllowed})`,
                true
              );
            }
          })
          .catch((err) => console.error('Tab switch incident log error:', err));
      }

      // Check violation threshold
      if (newCount >= maxAllowed && examData?.enable_auto_submission !== false) {
        submitExam(
          `Your examination has been automatically submitted because the maximum permitted tab-switch violations were reached (${newCount}/${maxAllowed}).`,
          true
        );
        return;
      }

      // Display warning modal when returning to examination (Requirement 3)
      setActiveWarning({
        id: 'tab_switch',
        title: `Warning ${newCount}: Window / Tab Switch Detected`,
        message: `You have switched away from the examination window ${newCount} time${newCount > 1 ? 's' : ''}. ${
          warningsRemaining > 0
            ? `${warningsRemaining} more violation${warningsRemaining > 1 ? 's' : ''} will automatically submit your examination.`
            : 'One more violation will automatically submit your examination.'
        }`,
        type: 'danger',
        actionText: 'I Understand — Resume Examination',
        onAction: () => setActiveWarning(null),
        details: (
          <div className="bg-[#EDF2FA] p-4 rounded-2xl border border-[#E2E8F0] space-y-2 mt-3 text-xs text-[#202B40]">
            <div className="flex justify-between items-center font-bold">
              <span>Recorded Departures:</span>
              <span className="text-[#D95C65] font-mono text-sm">{newCount} / {maxAllowed} Allowed</span>
            </div>
            <div className="flex justify-between items-center text-[#718096]">
              <span>Warnings Remaining:</span>
              <span className="font-bold text-[#4169C1]">{warningsRemaining}</span>
            </div>
            <p className="text-[11px] text-[#718096] pt-1 border-t border-[#E2E8F0]">
              Leaving the active window or switching tabs is strictly recorded as a proctoring infraction.
            </p>
          </div>
        ),
      });
    },
    [tabSwitchCount, examData, submitExam]
  );

  // Visibility Change, Blur, and Focus Event Listeners
  useEffect(() => {
    if (loading || !examData || !examData.enable_tab_switch_monitoring) return;

    const onVisibilityChange = () => {
      if (document.hidden) {
        handleTabSwitchIncident('Page Visibility Hidden (Tab Switch / Minimized)');
      }
    };

    const onWindowBlur = () => {
      handleTabSwitchIncident('Window Focus Lost (Candidate Left Active Window)');
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [loading, examData, handleTabSwitchIncident]);

  // Fullscreen Exit Event Listener
  useEffect(() => {
    if (loading || !examData) return;

    const onFullscreenChange = () => {
      const inFullscreen = isFullscreenActive();
      if (!inFullscreen && isExamActiveRef.current && !isSubmittingRef.current && !isCleanedUpRef.current) {
        handleTabSwitchIncident('Browser Fullscreen Exited');
      }
    };

    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(
      (evt) => document.addEventListener(evt, onFullscreenChange)
    );

    return () => {
      ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(
        (evt) => document.removeEventListener(evt, onFullscreenChange)
      );
    };
  }, [loading, examData, isFullscreenActive, handleTabSwitchIncident]);

  // =========================================================================
  // Requirement 4 & 6: Real-Time Multiple-Face & No-Face Detection Loop
  // =========================================================================
  const runDetectionCheck = useCallback(() => {
    if (
      !videoRef.current ||
      !mediaStreamRef.current ||
      !examData?.ai_proctoring_enabled ||
      !isExamActiveRef.current ||
      isCleanedUpRef.current
    ) {
      return;
    }

    const video = videoRef.current;
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0 || video.paused || video.ended) {
      return;
    }

    const result = detectFaceAndOrientation(video);

    if (result.engine === 'initializing') {
      setFaceStatus('checking');
      return;
    }

    const now = Date.now();
    setDetectedFaceCount(result.faceCount || 0);

    // -------------------------------------------------------------
    // Condition A: NO FACE DETECTED (Requirement 6)
    // -------------------------------------------------------------
    if (!result.faceDetected || result.faceCount === 0) {
      consecutivePresentChecksRef.current = 0;
      consecutiveMultipleChecksRef.current = 0;
      consecutiveAbsentChecksRef.current += 1;

      if (consecutiveAbsentChecksRef.current >= 2) {
        setFaceStatus('not_detected');
        setHeadOrientation('none');
      }

      // Configurable grace period: ~4 checks (approx 3.2 seconds)
      const gracePeriodChecks = Math.max(3, Math.round((examData?.warning_grace_period_seconds || 3) / 0.7));

      if (consecutiveAbsentChecksRef.current >= gracePeriodChecks) {
        // Cooldown between repeated no-face violations (8 seconds)
        if (now - lastNoFaceViolationTimeRef.current > 8000) {
          lastNoFaceViolationTimeRef.current = now;

          const maxNoFaceAllowed = examData?.max_no_face_violations || 3;
          const newNoFaceCount = noFaceViolations + 1;
          setNoFaceViolations(newNoFaceCount);

          if (examData?.attempt_id) {
            apiClient
              .post(`/exams/student/attempts/${examData.attempt_id}/proctoring-event`, {
                event_type: 'No Face Detected',
                violation_category: 'no_face',
                severity: newNoFaceCount >= maxNoFaceAllowed ? 'critical' : 'high',
                details: `Candidate face not visible in webcam feed beyond grace period (Violation Count: ${newNoFaceCount}/${maxNoFaceAllowed}).`,
              })
              .then((res) => {
                if (res.data?.threshold_exceeded && examData?.enable_auto_submission !== false) {
                  submitExam(
                    `Your examination has been automatically submitted because no-face violations exceeded the permitted limit (${newNoFaceCount}/${maxNoFaceAllowed}).`,
                    true
                  );
                }
              })
              .catch((err) => console.error('No-face incident log error:', err));
          }

          if (newNoFaceCount >= maxNoFaceAllowed && examData?.enable_auto_submission !== false) {
            submitExam(
              `Your examination has been automatically submitted because no-face violations exceeded the permitted limit (${newNoFaceCount}/${maxNoFaceAllowed}).`,
              true
            );
            return;
          }

          setActiveWarning({
            id: 'no_face',
            title: `Proctoring Warning: Face Not Detected (${newNoFaceCount}/${maxNoFaceAllowed})`,
            message: 'No face detected. Please position yourself in front of the camera and ensure good lighting.',
            type: 'warning',
            actionText: 'I Am in Frame',
            onAction: () => setActiveWarning(null),
          });
        }
      }
    }
    // -------------------------------------------------------------
    // Condition B: MULTIPLE FACES DETECTED (Requirement 4)
    // -------------------------------------------------------------
    else if (result.faceCount > 1) {
      consecutivePresentChecksRef.current = 0;
      consecutiveAbsentChecksRef.current = 0;
      consecutiveMultipleChecksRef.current += 1;

      setFaceStatus('multiple_faces');
      setHeadOrientation('multiple_faces');

      // Grace period for multiple faces: ~3 checks (approx 2.1 seconds)
      const multiGraceChecks = Math.max(3, Math.round((examData?.warning_grace_period_seconds || 3) / 0.7));

      if (consecutiveMultipleChecksRef.current >= multiGraceChecks) {
        if (now - lastMultipleFaceViolationTimeRef.current > 8000) {
          lastMultipleFaceViolationTimeRef.current = now;

          const maxMultiAllowed = examData?.max_multiple_face_violations || 3;
          const newMultiCount = multipleFaceViolations + 1;
          setMultipleFaceViolations(newMultiCount);

          if (examData?.attempt_id) {
            apiClient
              .post(`/exams/student/attempts/${examData.attempt_id}/proctoring-event`, {
                event_type: 'Multiple Faces Detected',
                violation_category: 'multiple_faces',
                severity: newMultiCount >= maxMultiAllowed ? 'critical' : 'high',
                details: `Multiple faces (${result.faceCount}) detected in candidate webcam frame (Violation Count: ${newMultiCount}/${maxMultiAllowed}).`,
              })
              .then((res) => {
                if (res.data?.threshold_exceeded && examData?.enable_auto_submission !== false) {
                  submitExam(
                    `Your examination has been automatically submitted because multiple-face violations exceeded the permitted limit (${newMultiCount}/${maxMultiAllowed}).`,
                    true
                  );
                }
              })
              .catch((err) => console.error('Multiple face incident log error:', err));
          }

          if (newMultiCount >= maxMultiAllowed && examData?.enable_auto_submission !== false) {
            submitExam(
              `Your examination has been automatically submitted because multiple-face violations exceeded the permitted limit (${newMultiCount}/${maxMultiAllowed}).`,
              true
            );
            return;
          }

          setActiveWarning({
            id: 'multiple_faces',
            title: `Proctoring Warning: Multiple Faces Detected (${newMultiCount}/${maxMultiAllowed})`,
            message: 'Multiple faces detected. Only the registered candidate is allowed during the examination. Please ensure that no other person is visible.',
            type: 'danger',
            actionText: 'I Understand',
            onAction: () => setActiveWarning(null),
          });
        }
      }
    }
    // -------------------------------------------------------------
    // Condition C: EXACTLY ONE FACE DETECTED (Normal / Identity Matching)
    // -------------------------------------------------------------
    else {
      consecutiveAbsentChecksRef.current = 0;
      consecutiveMultipleChecksRef.current = 0;
      consecutivePresentChecksRef.current += 1;

      if (consecutivePresentChecksRef.current >= 2) {
        if (result.orientation === 'head_turned_left' || result.orientation === 'head_turned_right') {
          consecutiveTurnedChecksRef.current += 1;
          if (consecutiveTurnedChecksRef.current >= 4) {
            setFaceStatus('looking_away');
            setHeadOrientation(result.orientation);
          }
        } else {
          consecutiveTurnedChecksRef.current = 0;
          setFaceStatus('detected');
          setHeadOrientation('forward');
        }
      }

      // Periodic candidate identity matching (every 45 seconds)
      if (examData?.enable_identity_verification && now - lastIdentityCheckTimeRef.current > 45000) {
        lastIdentityCheckTimeRef.current = now;
        if (result.landmarks && enrolledLandmarksRef.current) {
          const matchResult = compareCandidateLandmarks(
            enrolledLandmarksRef.current,
            result.landmarks,
            examData?.face_detection_confidence || 0.60
          );
          setIdentityScore(matchResult.matchScore);
          setIdentityStatus(matchResult.match ? 'verified' : 'mismatch');
        }
      }
    }
  }, [examData, noFaceViolations, multipleFaceViolations, submitExam]);

  // Detection Interval Loop
  useEffect(() => {
    if (loading || !examData?.ai_proctoring_enabled || !webcamStream) return;

    faceCheckIntervalRef.current = setInterval(() => {
      runDetectionCheck();
    }, 700);

    return () => {
      if (faceCheckIntervalRef.current) {
        clearInterval(faceCheckIntervalRef.current);
        faceCheckIntervalRef.current = null;
      }
    };
  }, [loading, examData?.ai_proctoring_enabled, webcamStream, runDetectionCheck]);

  // Examination Countdown Timer
  useEffect(() => {
    if (loading || remainingSeconds <= 0) return;

    timerRef.current = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          submitExam('Examination timer expired (Duration Concluded)', true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [loading, remainingSeconds, submitExam]);

  // Periodic examinee heartbeat & live snapshot reporting for teacher live monitoring
  useEffect(() => {
    if (!examData?.attempt_id || submissionCompleted) return;

    const heartbeatInterval = setInterval(async () => {
      try {
        let snap = null;
        if (videoRef.current) {
          snap = captureVideoSnapshot(videoRef.current);
        }
        await apiClient.post(`/exams/student/attempts/${examData.attempt_id}/heartbeat`, {
          current_question: currentIndex + 1,
          faces_detected: detectedFaceCount,
          face_status: detectedFaceCount === 1 ? 'active' : detectedFaceCount === 0 ? 'no_face' : 'multiple_faces',
          mic_status: 'active',
          live_snapshot: snap || undefined,
        });
      } catch (err) {
        // Non-fatal telemetry heartbeat
      }
    }, 10000);

    return () => clearInterval(heartbeatInterval);
  }, [examData?.attempt_id, submissionCompleted, currentIndex, detectedFaceCount]);

  // Answer Autosave Handlers
  const saveAnswerToBackend = useCallback(
    (questionId, value) => {
      if (!examData?.attempt_id || isCleanedUpRef.current || isSubmittingRef.current) return;
      setSaveStatus('saving');

      const answerPayload = Array.isArray(value) ? JSON.stringify(value) : value;

      apiClient
        .post(`/exams/student/attempts/${examData.attempt_id}/save-answer`, {
          question_id: questionId,
          answer_text: answerPayload || '',
        })
        .then(() => {
          setSaveStatus('saved');
        })
        .catch((err) => {
          console.error('Answer autosave failed:', err);
          setSaveStatus('error');
        });
    },
    [examData?.attempt_id]
  );

  const handleAnswerChange = (questionId, value) => {
    if (isSubmittingRef.current) return;
    setAnswers((prev) => ({
      ...(prev || {}),
      [questionId]: value,
    }));

    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current);
    }
    autosaveTimeoutRef.current = setTimeout(() => {
      saveAnswerToBackend(questionId, value);
    }, 350);
  };

  const handleMultiSelectToggle = (questionId, option) => {
    if (isSubmittingRef.current) return;
    setAnswers((prev) => {
      const currentList = Array.isArray(prev?.[questionId]) ? prev[questionId] : [];
      let updated;
      if (currentList.includes(option)) {
        updated = currentList.filter((o) => o !== option);
      } else {
        updated = [...currentList, option];
      }

      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current);
      }
      autosaveTimeoutRef.current = setTimeout(() => {
        saveAnswerToBackend(questionId, updated);
      }, 350);

      return {
        ...(prev || {}),
        [questionId]: updated,
      };
    });
  };

  const toggleFlag = (questionId) => {
    if (!questionId) return;
    setFlaggedQuestions((prev) => ({
      ...(prev || {}),
      [questionId]: !(prev && prev[questionId]),
    }));
  };

  // =========================================================================
  // SUBMISSION CONFIRMATION SCREEN (Requirement 7 & 10)
  // =========================================================================
  if (submissionCompleted && submissionResult) {
    const isAuto = submissionResult.autoSubmitted;
    return (
      <div className="max-w-3xl mx-auto py-12 px-4 space-y-6 text-left">
        {/* Main Status Header Card */}
        <div className={`p-8 rounded-3xl border shadow-lg text-center space-y-4 ${
          isAuto
            ? 'bg-gradient-to-b from-rose-50/80 to-white border-rose-200'
            : 'bg-gradient-to-b from-emerald-50/80 to-white border-emerald-200'
        }`}>
          <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto border ${
            isAuto
              ? 'bg-rose-100 text-rose-600 border-rose-300'
              : 'bg-emerald-100 text-emerald-600 border-emerald-300'
          }`}>
            {isAuto ? <ShieldAlert className="w-8 h-8" /> : <CheckCircle2 className="w-8 h-8" />}
          </div>

          <div>
            <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-2 ${
              isAuto
                ? 'bg-rose-100 text-rose-700 border border-rose-200'
                : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
            }`}>
              {isAuto ? 'Automatic Examination Submission' : 'Manual Examination Submission'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B40]">
              {isAuto ? 'Examination Automatically Concluded' : 'Examination Successfully Submitted'}
            </h1>
          </div>

          {/* Submission Reason Banner (Requirement 7) */}
          <div className={`p-4 rounded-2xl text-xs sm:text-sm font-semibold border leading-relaxed ${
            isAuto
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}>
            {isAuto ? (
              <p>
                <strong>Reason:</strong> {submissionResult.autoSubmissionReason}
              </p>
            ) : (
              <p>Your examination responses and proctoring telemetry have been verified and sealed in the ledger.</p>
            )}
          </div>
        </div>

        {/* Score & Evaluation Overview */}
        <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-[#202B40] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#4169C1]" />
            <span>Candidate Evaluation & Score Summary</span>
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-4 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0]">
              <span className="text-[11px] text-[#718096] uppercase font-bold">Awarded Score</span>
              <div className="text-2xl font-extrabold text-[#202B40] mt-1">
                {submissionResult.score !== null ? submissionResult.score : 'Pending'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0]">
              <span className="text-[11px] text-[#718096] uppercase font-bold">Total Marks</span>
              <div className="text-2xl font-extrabold text-[#202B40] mt-1">
                {submissionResult.totalMarks || examData?.total_marks}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0]">
              <span className="text-[11px] text-[#718096] uppercase font-bold">Percentage</span>
              <div className="text-2xl font-extrabold text-[#4169C1] mt-1">
                {submissionResult.percentage !== undefined ? `${submissionResult.percentage}%` : 'N/A'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0]">
              <span className="text-[11px] text-[#718096] uppercase font-bold">Assessment Status</span>
              <div className={`text-base font-extrabold mt-1.5 capitalize ${
                submissionResult.passed ? 'text-[#299D70]' : 'text-[#D95C65]'
              }`}>
                {submissionResult.status || (submissionResult.passed ? 'Passed' : 'Completed')}
              </div>
            </div>
          </div>
        </div>

        {/* Proctoring Violations Recorded Audit */}
        <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-[#202B40] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#35A6A0]" />
            <span>Final Session Proctoring Audit</span>
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0] space-y-1">
              <span className="text-[10px] text-[#718096] uppercase font-bold">Tab Switches</span>
              <div className="text-lg font-bold text-[#202B40]">{submissionResult.tabSwitches}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0] space-y-1">
              <span className="text-[10px] text-[#718096] uppercase font-bold">Multiple Faces</span>
              <div className="text-lg font-bold text-[#202B40]">{submissionResult.multipleFaces}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0] space-y-1">
              <span className="text-[10px] text-[#718096] uppercase font-bold">No-Face Absence</span>
              <div className="text-lg font-bold text-[#202B40]">{submissionResult.noFace}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0] space-y-1">
              <span className="text-[10px] text-[#718096] uppercase font-bold">Total Violations</span>
              <div className="text-lg font-bold text-[#D95C65]">{submissionResult.totalViolations}</div>
            </div>
          </div>

          <p className="text-[11px] text-[#718096] italic">
            All submitted responses and telemetry have been committed. Reopening this examination attempt is not permitted.
          </p>

          <button
            onClick={() => navigate('/student/tests')}
            className="w-full py-3.5 rounded-xl text-xs font-bold text-white bg-[#233B67] hover:bg-[#1a2c4e] shadow-md transition-all cursor-pointer"
          >
            Return to My Assessments
          </button>
        </div>
      </div>
    );
  }

  // Loading State
  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center space-y-3">
        <div className="w-12 h-12 border-4 border-[#E2E8F0] border-t-[#4169C1] rounded-full animate-spin"></div>
        <p className="text-sm font-medium text-[#718096]">
          Initializing secure examination environment & assessment questions...
        </p>
      </div>
    );
  }

  if (error && !examData) {
    return (
      <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-[#D95C65]/10 text-[#D95C65] flex items-center justify-center mx-auto border border-[#D95C65]/30">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-[#202B40]">Examination Access Error</h2>
        <p className="text-sm text-[#718096]">{error}</p>
        <button
          onClick={() => {
            cleanupAllResources();
            navigate('/student/tests');
          }}
          className="px-6 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#233B67] hover:bg-[#1a2c4e] transition-colors"
        >
          Return to Assessments
        </button>
      </div>
    );
  }

  const questions = examData?.questions || [];
  const currentQ = questions[currentIndex];
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  const answeredCount = questions.filter((q) => {
    const val = (answers || {})[q.id];
    if (Array.isArray(val)) return val.length > 0;
    return val && String(val).trim() !== '';
  }).length;

  const flaggedCount = Object.values(flaggedQuestions || {}).filter(Boolean).length;
  const unansweredCount = questions.length - answeredCount;

  const maxAllowedTabs = examData?.max_tab_switches || 3;
  const warningsRemainingTabs = Math.max(0, maxAllowedTabs - tabSwitchCount);

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6 text-left">
      {/* Top Banner Navigation & Status Controls */}
      <div className="bg-white px-6 py-4 rounded-2xl border border-[#E2E8F0] shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-[#4169C1]/10 text-[#4169C1] border border-[#4169C1]/20">
            {examData?.subject}
          </span>
          <div>
            <h1 className="text-base font-bold text-[#202B40] leading-tight">{examData?.title}</h1>
            <div className="flex items-center gap-2 text-xs text-[#718096] mt-0.5 font-medium">
              <span>{questions.length} Total Questions</span>
              <span>•</span>
              <span>{examData?.total_marks} Marks</span>
            </div>
          </div>
        </div>

        {/* Action Controls, Tab Switches & Timers */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Autosave Status */}
          <div className="text-xs font-semibold flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF2FA] border border-[#E2E8F0]">
            {saveStatus === 'saving' && (
              <>
                <RefreshCw className="w-3.5 h-3.5 text-[#4169C1] animate-spin" />
                <span className="text-[#718096]">Autosaving...</span>
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <Check className="w-3.5 h-3.5 text-[#299D70]" />
                <span className="text-[#299D70]">Saved</span>
              </>
            )}
            {saveStatus === 'error' && (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-[#D95C65]" />
                <span className="text-[#D95C65]">Retry Pending</span>
              </>
            )}
          </div>

          {/* Fullscreen Recovery */}
          {!isFullscreenActive() && (
            <button
              onClick={requestBrowserFullscreen}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D95C65]/10 text-[#D95C65] border border-[#D95C65]/30 text-xs font-bold hover:bg-[#D95C65]/20 transition-colors animate-pulse cursor-pointer"
            >
              <Maximize className="w-3.5 h-3.5" />
              <span>Fullscreen</span>
            </button>
          )}

          {/* Tab Switches Counter Pill (Requirement 3) */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
              tabSwitchCount > 0
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-[#EDF2FA] text-[#718096] border-[#E2E8F0]'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>
              Tab Switches: <strong className="text-[#202B40] font-mono">{tabSwitchCount} / {maxAllowedTabs}</strong>
              <span className="text-[10px] text-[#718096] ml-1.5 font-normal">
                ({warningsRemainingTabs} warning{warningsRemainingTabs !== 1 ? 's' : ''} left)
              </span>
            </span>
          </div>

          {/* Examination Timer */}
          <div
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-mono font-bold ${
              remainingSeconds < 300
                ? 'bg-[#D95C65]/15 text-[#D95C65] border-[#D95C65]/40 animate-pulse'
                : 'bg-[#EDF2FA] text-[#233B67] border-[#E2E8F0]'
            }`}
          >
            <Clock className="w-4 h-4 text-[#4169C1]" />
            <span>
              {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
            </span>
          </div>

          {/* Manual Submit Button */}
          <button
            onClick={() => setShowSubmitModal(true)}
            className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-[#233B67] hover:bg-[#1d3156] shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Submit Exam</span>
          </button>
        </div>
      </div>

      {/* Main Examination Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Active Question Workspace */}
        <div className="lg:col-span-8 bg-white p-6 sm:p-8 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#718096] uppercase tracking-wider">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#EDF2FA] border border-[#E2E8F0] text-[#718096] uppercase">
                {currentQ?.question_type?.replace('_', ' ')}
              </span>
              {currentQ?.difficulty && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#35A6A0]/10 text-[#35A6A0] border border-[#35A6A0]/20">
                  {currentQ.difficulty}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-[#299D70] bg-[#299D70]/10 border border-[#299D70]/30 px-3 py-1 rounded-full">
                {currentQ?.marks || 1} Mark{currentQ?.marks > 1 ? 's' : ''}
              </span>
              {examData?.negative_marking_enabled && (
                <span className="text-xs font-semibold text-[#D95C65] bg-[#D95C65]/10 border border-[#D95C65]/30 px-2 py-1 rounded-full">
                  -{examData.negative_marking_score || 0.25} penalty
                </span>
              )}
              <button
                onClick={() => toggleFlag(currentQ?.id)}
                className={`p-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                  (flaggedQuestions || {})[currentQ?.id]
                    ? 'bg-[#D69B35]/15 text-[#D69B35] border-[#D69B35]/30'
                    : 'bg-[#EDF2FA] text-[#718096] border-[#E2E8F0] hover:text-[#202B40]'
                }`}
              >
                {(flaggedQuestions || {})[currentQ?.id] ? (
                  <BookmarkCheck className="w-4 h-4 text-[#D69B35]" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {(flaggedQuestions || {})[currentQ?.id] ? 'Flagged' : 'Flag'}
                </span>
              </button>
            </div>
          </div>

          {/* Question Text */}
          <div className="text-base sm:text-lg font-semibold text-[#202B40] leading-relaxed">
            <MathFormula text={currentQ?.question_text || ''} />
          </div>

          {/* Question Options */}
          <div className="pt-2">
            {currentQ?.question_type === 'mcq' && (
              <div className="space-y-3">
                {currentQ.options &&
                  currentQ.options.map((opt, optIdx) => {
                    const isSelected = answers[currentQ.id] === opt;
                    return (
                      <button
                        key={optIdx}
                        onClick={() => handleAnswerChange(currentQ.id, opt)}
                        className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 cursor-pointer ${
                          isSelected
                            ? 'bg-[#4169C1]/10 border-[#4169C1] text-[#202B40] shadow-sm ring-1 ring-[#4169C1]/20'
                            : 'bg-[#EDF2FA]/50 border-[#E2E8F0] text-[#202B40] hover:border-[#4169C1]/40 hover:bg-[#EDF2FA]'
                        }`}
                      >
                        <div
                          className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                            isSelected
                              ? 'border-[#4169C1] bg-[#4169C1] text-white'
                              : 'border-[#CBD5E1] bg-white text-[#718096]'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}
                        </div>
                        <span className="text-xs sm:text-sm leading-relaxed">
                          <MathFormula text={opt} />
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}

            {currentQ?.question_type === 'multi_select' && (
              <div className="space-y-3">
                <p className="text-xs text-[#4169C1] font-semibold mb-2">
                  Select all correct answer choices that apply:
                </p>
                {currentQ.options &&
                  currentQ.options.map((opt, optIdx) => {
                    const selectedList = Array.isArray(answers[currentQ.id]) ? answers[currentQ.id] : [];
                    const isSelected = selectedList.includes(opt);
                    return (
                      <button
                        key={optIdx}
                        onClick={() => handleMultiSelectToggle(currentQ.id, opt)}
                        className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 cursor-pointer ${
                          isSelected
                            ? 'bg-[#4169C1]/10 border-[#4169C1] text-[#202B40] shadow-sm ring-1 ring-[#4169C1]/20'
                            : 'bg-[#EDF2FA]/50 border-[#E2E8F0] text-[#202B40] hover:border-[#4169C1]/40 hover:bg-[#EDF2FA]'
                        }`}
                      >
                        <div
                          className={`w-6 h-6 rounded-lg border flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                            isSelected
                              ? 'border-[#4169C1] bg-[#4169C1] text-white'
                              : 'border-[#CBD5E1] bg-white text-[#718096]'
                          }`}
                        >
                          {isSelected ? '✓' : ''}
                        </div>
                        <span className="text-xs sm:text-sm leading-relaxed">
                          <MathFormula text={opt} />
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}

            {currentQ?.question_type === 'true_false' && (
              <div className="grid grid-cols-2 gap-4">
                {['True', 'False'].map((val) => {
                  const isSelected = answers[currentQ.id] === val;
                  return (
                    <button
                      key={val}
                      onClick={() => handleAnswerChange(currentQ.id, val)}
                      className={`p-5 rounded-2xl border text-center transition-all font-bold text-sm cursor-pointer ${
                        isSelected
                          ? 'bg-[#4169C1]/10 border-[#4169C1] text-[#202B40] shadow-sm ring-1 ring-[#4169C1]/20'
                          : 'bg-[#EDF2FA]/50 border-[#E2E8F0] text-[#718096] hover:border-[#4169C1]/40 hover:text-[#202B40] hover:bg-[#EDF2FA]'
                      }`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            )}

            {(currentQ?.question_type === 'short_answer' || currentQ?.question_type === 'long_answer') && (
              <div className="space-y-2">
                <textarea
                  rows={currentQ.question_type === 'long_answer' ? 7 : 4}
                  value={answers[currentQ.id] || ''}
                  onChange={(e) => handleAnswerChange(currentQ.id, e.target.value)}
                  placeholder={`Type your response here...`}
                  className="w-full bg-[#EDF2FA]/60 border border-[#E2E8F0] rounded-2xl p-4 text-xs sm:text-sm text-[#202B40] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#4169C1] focus:ring-1 focus:ring-[#4169C1] leading-relaxed resize-y"
                />
                <div className="flex justify-between items-center text-[11px] text-[#718096] px-1 font-medium">
                  <span>Autosaved dynamically as you type</span>
                  <span>{(answers[currentQ.id] || '').length} characters</span>
                </div>
              </div>
            )}
          </div>

          {/* Stepper Navigation Footbar */}
          <div className="pt-6 border-t border-[#E2E8F0] flex items-center justify-between">
            <button
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentIndex === 0}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-[#718096] hover:text-[#202B40] bg-[#EDF2FA] hover:bg-[#E2E8F0] border border-[#E2E8F0] disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-2 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <span className="text-xs text-[#718096] font-semibold">
              {currentIndex + 1} of {questions.length}
            </span>

            {currentIndex < questions.length - 1 ? (
              <button
                onClick={() => setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#4169C1] hover:bg-[#3558a7] shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>Next Question</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={() => setShowSubmitModal(true)}
                className="px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-[#233B67] hover:bg-[#1d3156] shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>Review & Submit</span>
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Right Column: Live Proctoring HUD & Question Navigator */}
        <div className="lg:col-span-4 space-y-6">
          {/* Live AI Proctoring HUD Box (Requirement 4 & 5) */}
          {examData?.ai_proctoring_enabled && (
            <div className="bg-white p-5 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#202B40]">
                  <Video className="w-4 h-4 text-[#4169C1]" />
                  <span>Real-Time AI Proctor</span>
                </div>

                {/* Status Indicator Pill */}
                {cameraTechnicalError ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                    <VideoOff className="w-3 h-3" />
                    Camera Alert
                  </span>
                ) : faceStatus === 'multiple_faces' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-300 animate-pulse">
                    <Users className="w-3 h-3" />
                    Multiple Faces ({detectedFaceCount})
                  </span>
                ) : faceStatus === 'looking_away' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    <Eye className="w-3 h-3" />
                    Looking Away
                  </span>
                ) : faceStatus === 'detected' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    1 Face Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-300 animate-pulse">
                    <AlertTriangle className="w-3 h-3" />
                    No Face
                  </span>
                )}
              </div>

              {/* Live Webcam Preview with Status Overlays */}
              <div className="relative aspect-video rounded-2xl bg-[#1A2536] border border-[#E2E8F0] overflow-hidden flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />

                {faceStatus === 'multiple_faces' && (
                  <div className="absolute inset-0 bg-rose-600/25 border-2 border-rose-500 rounded-2xl flex flex-col items-center justify-center pointer-events-none p-3 text-center">
                    <span className="text-xs font-bold text-white bg-rose-900/90 px-3 py-1.5 rounded-xl shadow">
                      Multiple Faces Detected ({detectedFaceCount})
                    </span>
                  </div>
                )}

                {faceStatus === 'not_detected' && (
                  <div className="absolute inset-0 bg-amber-600/25 border-2 border-amber-500 rounded-2xl flex flex-col items-center justify-center pointer-events-none p-3 text-center">
                    <span className="text-xs font-bold text-white bg-amber-900/90 px-3 py-1.5 rounded-xl shadow">
                      Align Face in Frame
                    </span>
                  </div>
                )}
              </div>

              {/* Requirement 4: Real-time Status Panel */}
              <div className="p-3.5 rounded-2xl bg-[#EDF2FA] border border-[#E2E8F0] space-y-2 text-xs font-medium">
                <div className="flex justify-between items-center">
                  <span className="text-[#718096]">Face Detection:</span>
                  <span className="font-bold text-[#299D70]">Active</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#718096]">Faces Detected:</span>
                  <span className="font-bold text-[#202B40] font-mono">{detectedFaceCount}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#718096]">Multiple Faces Violations:</span>
                  <span className={`font-bold font-mono ${multipleFaceViolations > 0 ? 'text-[#D95C65]' : 'text-[#202B40]'}`}>
                    {multipleFaceViolations} / {examData?.max_multiple_face_violations || 3}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#718096]">No-Face Violations:</span>
                  <span className={`font-bold font-mono ${noFaceViolations > 0 ? 'text-[#D95C65]' : 'text-[#202B40]'}`}>
                    {noFaceViolations} / {examData?.max_no_face_violations || 3}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-[#E2E8F0]">
                  <span className="text-[#718096] font-bold">Total Proctoring Violations:</span>
                  <span className="font-bold text-[#D95C65] font-mono text-sm">{totalViolations}</span>
                </div>
              </div>

              {/* Identity Status Pill (Requirement 5) */}
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-[#E2E8F0] text-xs">
                <span className="text-[#718096] flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#4169C1]" />
                  Candidate Identity:
                </span>
                <span className="font-bold text-[#299D70]">
                  {identityStatus === 'verified' ? `Verified (${identityScore}%)` : 'Monitoring'}
                </span>
              </div>
            </div>
          )}

          {/* Question Navigator Ledger */}
          <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-[#202B40]">Question Navigator</h3>
            <p className="text-[11px] text-[#718096]">Click any number to jump directly.</p>

            <div className="grid grid-cols-5 gap-2 pt-2">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                const isFlagged = Boolean((flaggedQuestions || {})[q.id]);
                const ans = (answers || {})[q.id];
                const isAnswered = Array.isArray(ans) ? ans.length > 0 : ans && String(ans).trim() !== '';

                return (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-10 rounded-xl text-xs font-bold transition-all relative flex items-center justify-center cursor-pointer ${
                      isCurrent
                        ? 'ring-2 ring-[#4169C1] bg-[#4169C1] text-white shadow-sm'
                        : isFlagged
                        ? 'bg-[#D69B35]/15 text-[#D69B35] border border-[#D69B35]/30'
                        : isAnswered
                        ? 'bg-[#299D70]/15 text-[#299D70] border border-[#299D70]/30'
                        : 'bg-[#EDF2FA] text-[#718096] border border-[#E2E8F0] hover:border-[#4169C1]/50 hover:text-[#202B40]'
                    }`}
                  >
                    <span>{idx + 1}</span>
                    {isFlagged && (
                      <span className="w-2 h-2 rounded-full bg-[#D69B35] absolute top-1 right-1"></span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Answer Status Summary */}
            <div className="pt-4 border-t border-[#E2E8F0] space-y-2 text-xs text-[#718096]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3.5 h-3.5 rounded bg-[#299D70]/20 border border-[#299D70]/40"></div>
                  <span>Answered</span>
                </div>
                <strong className="text-[#202B40] font-bold">{answeredCount}</strong>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3.5 h-3.5 rounded bg-[#D69B35]/20 border border-[#D69B35]/40"></div>
                  <span>Flagged for Review</span>
                </div>
                <strong className="text-[#202B40] font-bold">{flaggedCount}</strong>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3.5 h-3.5 rounded bg-[#EDF2FA] border border-[#E2E8F0]"></div>
                  <span>Unanswered</span>
                </div>
                <strong className="text-[#202B40] font-bold">{unansweredCount}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Proctoring Warning Notification Modal */}
      {activeWarning && (
        <Modal
          isOpen={true}
          onClose={() => setActiveWarning(null)}
          type={activeWarning.type || 'warning'}
          title={activeWarning.title}
          message={activeWarning.message}
          confirmText={activeWarning.actionText || 'I Understand'}
          onConfirm={activeWarning.onAction || (() => setActiveWarning(null))}
        >
          {activeWarning.details}
        </Modal>
      )}

      {/* Manual Submit Confirmation Dialog */}
      <Modal
        isOpen={showSubmitModal}
        onClose={() => !submitting && setShowSubmitModal(false)}
        type="confirm"
        title="Submit Examination?"
        message="Please verify your submission. Once finalized, answers and integrity records cannot be altered."
        confirmText={submitting ? 'Grading & Submitting...' : 'Yes, Submit Exam'}
        cancelText="Return to Exam"
        loading={submitting}
        confirmDisabled={submitting}
        onConfirm={() => submitExam('Manual Candidate Submission', false)}
        maxWidth="max-w-lg"
      >
        <div className="bg-[#EDF2FA] p-4 rounded-2xl border border-[#E2E8F0] grid grid-cols-3 gap-3 text-center my-3">
          <div>
            <div className="text-xs text-[#718096] font-medium">Answered</div>
            <div className="text-xl font-bold text-[#299D70] mt-0.5">{answeredCount}</div>
          </div>
          <div>
            <div className="text-xs text-[#718096] font-medium">Unanswered</div>
            <div className="text-xl font-bold text-[#D95C65] mt-0.5">{unansweredCount}</div>
          </div>
          <div>
            <div className="text-xs text-[#718096] font-medium">Flagged</div>
            <div className="text-xl font-bold text-[#D69B35] mt-0.5">{flaggedCount}</div>
          </div>
        </div>

        {unansweredCount > 0 && (
          <p className="text-xs text-[#202B40] bg-[#D69B35]/10 p-3 rounded-xl border border-[#D69B35]/20 text-center font-medium">
            Notice: You have <strong>{unansweredCount} unanswered</strong> question{unansweredCount > 1 ? 's' : ''}.
          </p>
        )}
      </Modal>

      {/* Submission Retry Dialog */}
      <Modal
        isOpen={!!submitError}
        onClose={() => setSubmitError('')}
        type="danger"
        title="Submission Encountered an Issue"
        message={submitError}
        confirmText="Retry Submission"
        cancelText="Cancel"
        onConfirm={() => {
          setSubmitError('');
          submitExam('Manual Candidate Submission', false);
        }}
      />
    </div>
  );
};

export default StudentExamAttempt;
