import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient, { formatApiError } from '../api/axios';
import Modal from '../components/Modal';
import {
  BarChart2,
  Users,
  Award,
  CheckCircle,
  XCircle,
  AlertTriangle,
  AlertCircle,
  ArrowLeft,
  Clock,
  Shield,
  Eye,
  Save,
  RefreshCw,
  Search,
  CheckCircle2,
  X,
  FileText,
  UserCheck,
  ShieldAlert,
  Calendar,
  Camera,
  Mic,
  Activity,
} from 'lucide-react';

const TeacherExamResults = () => {
  const { examId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeReportTab, setActiveReportTab] = useState('submissions'); // 'submissions', 'proctoring', or 'live'

  // Live Real-Time Active Monitoring State
  const [liveExaminees, setLiveExaminees] = useState([]);

  // Detailed Candidate Attempt State
  const [selectedAttemptId, setSelectedAttemptId] = useState(null);
  const [attemptDetail, setAttemptDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [gradeInput, setGradeInput] = useState({});
  const [feedbackInput, setFeedbackInput] = useState({});
  const [feedbackModal, setFeedbackModal] = useState({ isOpen: false, title: '', message: '', type: 'info' });
  const [savingGradeId, setSavingGradeId] = useState(null);

  const fetchLiveExaminees = useCallback(async () => {
    try {
      const res = await apiClient.get(`/exams/teacher/${examId}/live-presence`);
      setLiveExaminees(res.data?.examinees || []);
    } catch (err) {
      // non-fatal
    }
  }, [examId]);

  useEffect(() => {
    if (activeReportTab === 'live') {
      fetchLiveExaminees();
      const interval = setInterval(fetchLiveExaminees, 4000);
      return () => clearInterval(interval);
    }
  }, [activeReportTab, fetchLiveExaminees]);

  const formatProctoringEventType = (type) => {
    if (!type) return 'Proctoring Flag';
    const mapping = {
      face_not_detected: 'No Face Detected',
      no_face_detected: 'No Face Detected',
      multiple_faces_detected: 'Multiple Faces Detected',
      head_turned_left: 'Head Turned Left',
      head_turned_right: 'Head Turned Right',
      tab_switch: 'Tab Switch / Focus Lost',
      identity_mismatch: 'Identity Verification Mismatch',
      examination_auto_submitted: 'Automatic Examination Submission',
    };
    return mapping[type] || type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const fetchResults = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError('');

    try {
      const [examRes, subsRes] = await Promise.all([
        apiClient.get(`/exams/${examId}`),
        apiClient.get(`/exams/teacher/${examId}/submissions`),
      ]);
      setData(examRes.data);
      setSubmissions(subsRes.data || []);
    } catch (err) {
      setError(formatApiError(err, 'Failed to fetch examination results'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchResults();
  }, [examId]);

  const handleOpenAttemptDetail = async (attemptId) => {
    setSelectedAttemptId(attemptId);
    setLoadingDetail(true);
    try {
      const res = await apiClient.get(`/exams/teacher/${examId}/submissions/${attemptId}`);
      setAttemptDetail(res.data);
      const initialGrades = {};
      const initialFeedbacks = {};
      (res.data.questions || []).forEach((q) => {
        if (q.question_type === 'short_answer' || q.question_type === 'long_answer') {
          initialGrades[q.question_id] = q.awarded_marks !== null ? q.awarded_marks : '';
          initialFeedbacks[q.question_id] = q.teacher_feedback || '';
        }
      });
      setGradeInput(initialGrades);
      setFeedbackInput(initialFeedbacks);
    } catch (err) {
      setFeedbackModal({
        isOpen: true,
        title: 'Error',
        message: formatApiError(err, 'Failed to load attempt details'),
        type: 'error',
      });
      setSelectedAttemptId(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveEvaluation = async (questionId) => {
    const rawMarks = gradeInput[questionId];
    const marks = parseFloat(rawMarks);
    if (isNaN(marks) || marks < 0) {
      setFeedbackModal({
        isOpen: true,
        title: 'Invalid Marks',
        message: 'Please enter a valid non-negative number for awarded marks.',
        type: 'warning',
      });
      return;
    }

    setSavingGradeId(questionId);
    try {
      await apiClient.post(`/exams/teacher/attempts/${selectedAttemptId}/evaluate-answer`, {
        question_id: questionId,
        awarded_marks: marks,
        teacher_feedback: feedbackInput[questionId] || '',
      });

      setAttemptDetail((prev) => {
        if (!prev) return prev;
        const updatedQuestions = prev.questions.map((q) => {
          if (q.question_id === questionId) {
            return {
              ...q,
              awarded_marks: marks,
              teacher_feedback: feedbackInput[questionId] || '',
              is_correct: marks > 0,
            };
          }
          return q;
        });
        const newScore = updatedQuestions.reduce((acc, curr) => acc + (parseFloat(curr.awarded_marks) || 0), 0);
        return { ...prev, questions: updatedQuestions, score: Math.round(newScore * 100) / 100 };
      });

      setSubmissions((prev) =>
        prev.map((sub) => {
          if (sub.attempt_id === selectedAttemptId) {
            return { ...sub, score: Math.round((sub.score || 0) * 100) / 100 };
          }
          return sub;
        })
      );

      setFeedbackModal({
        isOpen: true,
        title: 'Evaluation Saved',
        message: 'Subjective grade and feedback saved successfully.',
        type: 'success',
      });
    } catch (err) {
      setFeedbackModal({
        isOpen: true,
        title: 'Save Failed',
        message: formatApiError(err, 'Failed to save subjective evaluation.'),
        type: 'error',
      });
    } finally {
      setSavingGradeId(null);
    }
  };

  const filteredSubmissions = submissions.filter((sub) => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    return (
      (sub.student_name && sub.student_name.toLowerCase().includes(query)) ||
      (sub.student_email && sub.student_email.toLowerCase().includes(query)) ||
      (sub.roll_number && sub.roll_number.toLowerCase().includes(query))
    );
  });

  const totalSubs = submissions.length;
  const gradedSubs = submissions.filter((s) => s.score !== null);
  const avgScore = gradedSubs.length
    ? (gradedSubs.reduce((acc, curr) => acc + (curr.score || 0), 0) / gradedSubs.length).toFixed(1)
    : 'N/A';
  const passedCount = submissions.filter((s) => s.passed === true).length;
  const passRate = totalSubs ? Math.round((passedCount / totalSubs) * 100) : 0;
  const autoSubmittedCount = submissions.filter((s) => s.auto_submitted).length;
  const totalViolationsCount = submissions.reduce((sum, s) => sum + (s.total_violations || s.proctoring_alerts_count || 0), 0);

  if (loading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-3 border-[#4169C1] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm text-[#718096]">Loading examination results & candidate proctoring audit...</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-12 animate-fade-in font-sans">
      {/* Header */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#E2E8F0] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            onClick={() => navigate('/teacher/tests')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4169C1] hover:text-[#233B67] transition-colors mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Examinations</span>
          </button>
          <div className="flex items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-bold text-[#202B40] tracking-tight">{data?.title}</h1>
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                data?.status === 'published'
                  ? 'bg-[#299D70]/10 text-[#299D70] border border-[#299D70]/30'
                  : 'bg-[#D69B35]/10 text-[#D69B35] border border-[#D69B35]/30'
              }`}
            >
              {data?.status || (data?.is_published ? 'Published' : 'Draft')}
            </span>
          </div>
          <p className="text-xs text-[#718096]">
            Subject: <span className="font-semibold text-[#202B40]">{data?.subject}</span> • Total Marks:{' '}
            <span className="font-semibold text-[#202B40]">{data?.total_marks}</span> • Passing:{' '}
            <span className="font-semibold text-[#202B40]">{data?.passing_marks}</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchResults(true)}
            disabled={refreshing}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#718096] hover:text-[#202B40] bg-[#F5F7FC] hover:bg-[#EDF2FA] border border-[#E2E8F0] transition-all flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#4169C1]' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
          <button
            onClick={() => navigate(`/teacher/exams/${examId}/edit`)}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#233B67] hover:bg-[#1C2F52] shadow-sm shadow-[#233B67]/20 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Configure Proctoring</span>
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-4 sm:gap-6">
        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#718096]">Total Submissions</span>
            <div className="w-8 h-8 rounded-lg bg-[#4169C1]/10 text-[#4169C1] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#202B40] tracking-tight">{totalSubs}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#718096]">Average Score</span>
            <div className="w-8 h-8 rounded-lg bg-[#35A6A0]/10 text-[#35A6A0] flex items-center justify-center">
              <BarChart2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#202B40] tracking-tight">{avgScore}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#718096]">Pass Rate</span>
            <div className="w-8 h-8 rounded-lg bg-[#299D70]/10 text-[#299D70] flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#202B40] tracking-tight">{passRate}%</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#718096]">Auto-Submitted</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-rose-600 tracking-tight">{autoSubmittedCount}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#E2E8F0] shadow-sm space-y-1 col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#718096]">Total Proctoring Incidents</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-amber-600 tracking-tight">{totalViolationsCount}</div>
        </div>
      </div>

      {/* Main Tabs Container: Submissions vs Proctoring Reports vs Live Active Monitoring */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#E2E8F0] shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveReportTab('submissions')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeReportTab === 'submissions'
                  ? 'bg-[#233B67] text-white shadow-sm'
                  : 'bg-[#EDF2FA] text-[#718096] hover:text-[#202B40]'
              }`}
            >
              Candidate Submissions ({totalSubs})
            </button>
            <button
              onClick={() => setActiveReportTab('proctoring')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeReportTab === 'proctoring'
                  ? 'bg-[#233B67] text-white shadow-sm'
                  : 'bg-[#EDF2FA] text-[#718096] hover:text-[#202B40]'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Proctoring Audit & Reports</span>
            </button>
            <button
              onClick={() => setActiveReportTab('live')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeReportTab === 'live'
                  ? 'bg-[#233B67] text-white shadow-sm'
                  : 'bg-[#EDF2FA] text-[#718096] hover:text-[#202B40]'
              }`}
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <Camera className="w-3.5 h-3.5" />
              <span>Live Active Monitoring ({liveExaminees.length})</span>
            </button>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-[#718096] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search candidate name, email, roll no..."
              className="w-full bg-[#F5F7FC] border border-[#E2E8F0] rounded-xl pl-9 pr-3.5 py-2 text-xs text-[#202B40] placeholder-[#718096]/60 focus:outline-none focus:border-[#4169C1] focus:bg-white"
            />
          </div>
        </div>

        {/* Tab 1: Submissions Table */}
        {activeReportTab === 'submissions' && (
          <div>
            {filteredSubmissions.length === 0 ? (
              <div className="text-center py-16 text-[#718096] text-xs rounded-2xl bg-[#F5F7FC] border border-[#E2E8F0] space-y-2">
                <Users className="w-8 h-8 text-[#718096]/50 mx-auto" />
                <p>{searchQuery ? 'No submissions match your search query.' : 'No candidate submissions received yet.'}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[11px] font-bold text-[#718096] uppercase tracking-wider bg-[#F5F7FC]">
                      <th className="py-3 px-4">Candidate Name & ID</th>
                      <th className="py-3 px-4">Roll Number</th>
                      <th className="py-3 px-4">Score Obtained</th>
                      <th className="py-3 px-4">Outcome</th>
                      <th className="py-3 px-4">Tab Switches</th>
                      <th className="py-3 px-4">Security Flags</th>
                      <th className="py-3 px-4">Attempt Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]/60">
                    {filteredSubmissions.map((sub) => (
                      <tr key={sub.attempt_id} className="hover:bg-[#F5F7FC] transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-[#202B40] text-xs">{sub.student_name}</div>
                          <div className="text-[11px] text-[#718096]">{sub.student_email}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[#4169C1] font-semibold">{sub.roll_number}</td>
                        <td className="py-3.5 px-4 font-semibold text-[#202B40]">
                          {sub.score !== null ? `${sub.score} / ${sub.total_marks}` : 'Evaluating...'}
                          {sub.percentage !== undefined && sub.score !== null && (
                            <span className="text-[10px] text-[#718096] block font-normal">({sub.percentage}%)</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {sub.passed === true && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#299D70]/10 text-[#299D70] border border-[#299D70]/30">
                              <CheckCircle className="w-3 h-3 text-[#299D70]" />
                              <span>Passed</span>
                            </span>
                          )}
                          {sub.passed === false && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#D95C65]/10 text-[#D95C65] border border-[#D95C65]/30">
                              <XCircle className="w-3 h-3 text-[#D95C65]" />
                              <span>Failed</span>
                            </span>
                          )}
                          {sub.passed === null && <span className="text-[#718096] text-[11px]">Pending</span>}
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <span className={sub.tab_switch_count >= 3 ? 'text-[#D95C65] font-bold' : 'text-[#718096]'}>
                            {sub.tab_switch_count}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              (sub.total_violations || sub.proctoring_alerts_count || 0) > 0
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            <Shield className="w-3 h-3" />
                            {sub.total_violations || sub.proctoring_alerts_count || 0} Flags
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-[#718096]">
                          {sub.auto_submitted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 text-[10px] font-bold border border-rose-200">
                              <ShieldAlert className="w-3 h-3" />
                              Auto-Submitted
                            </span>
                          ) : (
                            <span className="capitalize">{sub.status}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleOpenAttemptDetail(sub.attempt_id)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#4169C1] hover:text-[#233B67] bg-[#EDF2FA] hover:bg-[#E2E8F0] transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Audit & Grade</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Proctoring Integrity Reports */}
        {activeReportTab === 'proctoring' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-[#F5F7FC] p-4 rounded-2xl border border-[#E2E8F0] text-xs text-[#202B40]">
              <span className="font-medium">
                Showing live candidate proctoring audit: Tab Switches, Multiple-Face Incursions, No-Face Absences, and Identity Verification records.
              </span>
              <span className="font-bold text-[#4169C1]">
                Total Flagged Sessions: {submissions.filter((s) => (s.total_violations || 0) > 0).length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] font-bold text-[#718096] uppercase tracking-wider bg-[#F5F7FC]">
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">Identity Status</th>
                    <th className="py-3 px-4">Tab Switches</th>
                    <th className="py-3 px-4">Multi-Face</th>
                    <th className="py-3 px-4">No-Face</th>
                    <th className="py-3 px-4">Auto-Submitted</th>
                    <th className="py-3 px-4">Total Flags</th>
                    <th className="py-3 px-4 text-right">Proctoring Timeline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]/60">
                  {filteredSubmissions.map((sub) => (
                    <tr key={sub.attempt_id} className="hover:bg-[#F5F7FC] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#202B40] text-xs">{sub.student_name}</div>
                        <div className="text-[11px] text-[#718096] font-mono">{sub.roll_number || sub.student_email}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            sub.identity_verification_status === 'verified'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          <UserCheck className="w-3 h-3" />
                          {sub.identity_verification_status || 'Unverified'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold">
                        <span className={sub.tab_switch_count >= (data?.max_tab_switches || 3) ? 'text-rose-600 font-bold' : 'text-[#202B40]'}>
                          {sub.tab_switch_count || 0}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold">
                        <span className={(sub.multiple_face_violations || 0) > 0 ? 'text-rose-600 font-bold' : 'text-[#202B40]'}>
                          {sub.multiple_face_violations || 0}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold">
                        <span className={(sub.no_face_violations || 0) > 0 ? 'text-amber-600 font-bold' : 'text-[#202B40]'}>
                          {sub.no_face_violations || 0}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {sub.auto_submitted ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 text-[10px] font-bold border border-rose-200">
                              <ShieldAlert className="w-3 h-3" />
                              Auto-Submitted
                            </span>
                            {sub.auto_submission_reason && (
                              <p className="text-[10px] text-rose-600 font-medium truncate max-w-xs" title={sub.auto_submission_reason}>
                                {sub.auto_submission_reason}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#299D70] font-semibold text-[11px]">Normal</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-sm">
                        <span className={(sub.total_violations || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                          {sub.total_violations || sub.proctoring_alerts_count || 0}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => handleOpenAttemptDetail(sub.attempt_id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#233B67] hover:bg-[#1a2c4e] transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>View Timeline</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Live Active Monitoring Grid */}
        {activeReportTab === 'live' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F5F7FC] p-4 rounded-2xl border border-[#E2E8F0] text-xs">
              <div className="flex items-center gap-2 text-[#202B40]">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
                <span className="font-bold">Real-Time Surveillance Desk:</span>
                <span className="text-[#718096]">Continuous telemetry updates every 4 seconds. Live webcam streams, mic states, and violation counters.</span>
              </div>
              <button
                onClick={fetchLiveExaminees}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-[#202B40] hover:bg-[#EDF2FA] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Desk</span>
              </button>
            </div>

            {liveExaminees.length === 0 ? (
              <div className="text-center py-20 text-[#718096] text-xs rounded-2xl bg-[#F5F7FC] border border-[#E2E8F0] space-y-3">
                <Camera className="w-10 h-10 text-[#718096]/40 mx-auto" />
                <h4 className="text-sm font-bold text-[#202B40]">No Active Examinees in Session</h4>
                <p className="max-w-md mx-auto text-[#718096]">
                  Candidate webcam feeds, face visibility telemetry, and real-time proctoring metrics will populate here automatically as students start this examination.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {liveExaminees.map((cand) => (
                  <div
                    key={cand.attempt_id}
                    className={`bg-white rounded-3xl border transition-all shadow-sm overflow-hidden flex flex-col ${
                      cand.has_suspicious_activity
                        ? 'border-amber-300 ring-2 ring-amber-100'
                        : 'border-[#E2E8F0] hover:border-[#4169C1]/50'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="p-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-bold text-[#202B40] truncate" title={cand.student_name}>
                          {cand.student_name}
                        </h4>
                        <p className="text-[10px] text-[#718096] font-mono">
                          ID: {cand.student_id} • {cand.student_email}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                        {cand.status}
                      </span>
                    </div>

                    {/* Live Webcam Preview */}
                    <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
                      {cand.captured_face_image ? (
                        <img
                          src={cand.captured_face_image}
                          alt={`${cand.student_name} Webcam`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center text-slate-400 space-y-2">
                          <Camera className="w-8 h-8 mx-auto opacity-50" />
                          <p className="text-[11px] font-medium">Awaiting Video Frame...</p>
                        </div>
                      )}

                      {/* Video Overlays */}
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/70 text-white backdrop-blur-xs flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-400" />
                          {cand.timer_display}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/70 text-white backdrop-blur-xs">
                          Q #{cand.current_question || 1}
                        </span>
                      </div>

                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold backdrop-blur-xs flex items-center gap-1 ${
                            cand.faces_detected === 1
                              ? 'bg-emerald-600/90 text-white'
                              : cand.faces_detected > 1
                              ? 'bg-rose-600/90 text-white animate-bounce'
                              : 'bg-amber-600/90 text-white'
                          }`}
                        >
                          <Activity className="w-3 h-3" />
                          {cand.faces_detected === 1
                            ? '1 Face Detected'
                            : cand.faces_detected > 1
                            ? `Multiple Faces (${cand.faces_detected})`
                            : 'No Face Visible'}
                        </span>

                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/70 text-white backdrop-blur-xs flex items-center gap-1">
                          <Mic className="w-3 h-3 text-emerald-400" />
                          Mic Active
                        </span>
                      </div>
                    </div>

                    {/* Suspicious Activity Warning Banner */}
                    {cand.has_suspicious_activity ? (
                      <div className="bg-amber-500/10 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-[11px] text-amber-900 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Suspicious activity flagged: review violation counts below.</span>
                      </div>
                    ) : (
                      <div className="bg-emerald-500/10 border-b border-emerald-200 px-4 py-1.5 flex items-center gap-2 text-[11px] text-emerald-900 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Telemetry compliant: no anomalies detected.</span>
                      </div>
                    )}

                    {/* Telemetry Counter Grid */}
                    <div className="p-4 grid grid-cols-3 gap-2 text-center border-b border-[#E2E8F0] bg-[#FDFEFE]">
                      <div className="p-2 rounded-xl bg-[#F5F7FC] border border-[#E2E8F0]">
                        <span className="block text-[10px] font-bold text-[#718096] uppercase tracking-wider">Tab Switches</span>
                        <span className={`text-xs font-bold ${cand.tab_switch_count >= cand.max_tab_switches ? 'text-rose-600' : 'text-[#202B40]'}`}>
                          {cand.tab_switch_count} / {cand.max_tab_switches}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-[#F5F7FC] border border-[#E2E8F0]">
                        <span className="block text-[10px] font-bold text-[#718096] uppercase tracking-wider">Multi-Face</span>
                        <span className={`text-xs font-bold ${cand.multiple_face_violations >= cand.max_multiple_face_violations ? 'text-rose-600' : 'text-[#202B40]'}`}>
                          {cand.multiple_face_violations} / {cand.max_multiple_face_violations}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-[#F5F7FC] border border-[#E2E8F0]">
                        <span className="block text-[10px] font-bold text-[#718096] uppercase tracking-wider">No Face</span>
                        <span className={`text-xs font-bold ${cand.no_face_violations >= cand.max_no_face_violations ? 'text-rose-600' : 'text-[#202B40]'}`}>
                          {cand.no_face_violations} / {cand.max_no_face_violations}
                        </span>
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="p-4 bg-white mt-auto flex items-center justify-between gap-3">
                      <div className="text-[10px] text-[#718096] font-medium">
                        Status: <span className="font-semibold text-[#202B40]">{cand.identity_verification_status}</span>
                      </div>
                      <button
                        onClick={() => handleOpenAttemptDetail(cand.attempt_id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#233B67] hover:bg-[#1C2F52] shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Inspect Timeline</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Candidate Attempt Detailed Inspection & Proctoring Audit Modal */}
      {selectedAttemptId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1A2536]/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border border-[#E2E8F0] rounded-3xl max-w-4xl w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] flex flex-col space-y-6">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#EDF2FA] text-[#4169C1] flex items-center justify-center font-bold">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#202B40]">
                    {attemptDetail?.student?.name || 'Candidate Attempt Audit'}
                  </h3>
                  <p className="text-xs text-[#718096]">
                    Roll No: <span className="font-semibold text-[#202B40]">{attemptDetail?.student?.roll_number}</span> •{' '}
                    {attemptDetail?.student?.email}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedAttemptId(null)}
                className="p-2 rounded-xl text-[#718096] hover:text-[#202B40] hover:bg-[#EDF2FA] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingDetail ? (
              <div className="py-20 flex flex-col items-center justify-center space-y-3">
                <div className="w-8 h-8 border-3 border-[#4169C1] border-t-transparent rounded-full animate-spin"></div>
                <p className="text-xs text-[#718096]">Loading comprehensive candidate attempt records...</p>
              </div>
            ) : (
              <div className="overflow-y-auto space-y-6 pr-2 flex-1">
                {/* Attempt Summary Pill Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F5F7FC] p-4 rounded-2xl border border-[#E2E8F0]">
                  <div>
                    <span className="text-[10px] font-bold text-[#718096] uppercase">Final Score</span>
                    <div className="text-base font-bold text-[#202B40]">
                      {attemptDetail?.score} / {attemptDetail?.total_marks}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-[#718096] uppercase">Identity Verification</span>
                    <div className="text-xs font-bold text-emerald-600 capitalize">
                      {attemptDetail?.identity_verification_status || 'Verified'}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-[#718096] uppercase">Tab Switches</span>
                    <div className="text-base font-bold text-[#202B40]">{attemptDetail?.tab_switch_count || 0}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-[#718096] uppercase">Submission Type</span>
                    <div className="text-xs font-bold text-[#202B40]">
                      {attemptDetail?.auto_submitted ? (
                        <span className="text-rose-600">Auto-Submitted ({attemptDetail.auto_submission_reason})</span>
                      ) : (
                        <span className="text-emerald-600">Manual Submission</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Biometric Verification Comparison */}
                <div className="p-4 rounded-2xl border border-[#E2E8F0] bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#202B40] uppercase tracking-wider flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-[#4169C1]" />
                      <span>Biometric Face Verification Audit</span>
                    </h4>
                    {attemptDetail?.identity_match_score && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Match Confidence: {Math.round(attemptDetail.identity_match_score * 100)}%
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    {attemptDetail?.reference_face_image && (
                      <div className="space-y-1.5 text-center">
                        <span className="text-[10px] text-[#718096] font-bold uppercase">Enrolled Reference Face</span>
                        <div className="aspect-video rounded-xl overflow-hidden bg-black border border-[#E2E8F0]">
                          <img src={attemptDetail.reference_face_image} alt="Enrolled Reference Face" className="w-full h-full object-cover" />
                        </div>
                      </div>
                    )}

                    {attemptDetail?.captured_face_image && (
                      <div className="space-y-1.5 text-center">
                        <span className="text-[10px] text-[#718096] font-bold uppercase">Live Examination Probe</span>
                        <div className="aspect-video rounded-xl overflow-hidden bg-black border border-[#E2E8F0]">
                          <img src={attemptDetail.captured_face_image} alt="Live Verification Probe" className="w-full h-full object-cover" />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Chronological Proctoring Event Timeline */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-[#202B40] uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-500" />
                    <span>Detailed Proctoring Event Timeline ({attemptDetail?.proctoring_events?.length || 0} Events)</span>
                  </h4>

                  {!attemptDetail?.proctoring_events || attemptDetail.proctoring_events.length === 0 ? (
                    <p className="text-xs text-[#299D70] bg-[#299D70]/10 p-3 rounded-xl border border-[#299D70]/30 font-medium text-center">
                      ✓ No proctoring infractions or anomalous behaviors were logged during this examination.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0]">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-[#F5F7FC] border-b border-[#E2E8F0] text-[10px] font-bold text-[#718096] uppercase">
                            <th className="py-2 px-3">Timestamp</th>
                            <th className="py-2 px-3">Event Type</th>
                            <th className="py-2 px-3">Severity</th>
                            <th className="py-2 px-3">Event Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]/60">
                          {attemptDetail.proctoring_events.map((inc, i) => (
                            <tr key={inc.id || i} className="hover:bg-[#F5F7FC]">
                              <td className="py-2 px-3 font-mono text-[#718096] whitespace-nowrap">
                                {inc.created_at ? new Date(inc.created_at).toLocaleTimeString() : 'N/A'}
                              </td>
                              <td className="py-2 px-3 font-semibold text-[#202B40]">
                                {formatProctoringEventType(inc.event_type)}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    inc.severity === 'critical'
                                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                      : inc.severity === 'high'
                                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                                  }`}
                                >
                                  {inc.severity || 'Medium'}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-[#718096]">{inc.details || 'Telemetry warning triggered'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Candidate Answers & Subjective Grading */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-[#202B40] uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#4169C1]" />
                    <span>Submitted Answers & Subjective Review</span>
                  </h4>

                  {(attemptDetail?.questions || []).map((q, idx) => (
                    <div key={q.question_id || idx} className="p-4 rounded-2xl border border-[#E2E8F0] bg-[#F5F7FC]/50 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#202B40]">
                          Question #{idx + 1} ({q.question_type.toUpperCase()})
                        </span>
                        <span className="text-xs font-mono font-semibold text-[#718096]">Max Marks: {q.marks}</span>
                      </div>

                      <p className="text-xs text-[#202B40] font-medium">{q.question_text}</p>

                      <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] space-y-1">
                        <span className="text-[10px] font-bold text-[#718096] uppercase tracking-wider">Candidate Response</span>
                        <p className="text-xs text-[#202B40] whitespace-pre-wrap">{q.student_answer || 'No answer submitted'}</p>
                      </div>

                      {q.explanation && (
                        <p className="text-[11px] text-[#718096] bg-amber-50 p-2 rounded-lg border border-amber-200">
                          <strong>Reference Rubric:</strong> {q.explanation}
                        </p>
                      )}

                      {/* Manual Grade Override for Subjective Questions */}
                      {(q.question_type === 'short_answer' || q.question_type === 'long_answer') && (
                        <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3 bg-white p-3 rounded-xl border border-[#E2E8F0]">
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-bold text-[#202B40]">Awarded Marks:</label>
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max={q.marks}
                              value={gradeInput[q.question_id] !== undefined ? gradeInput[q.question_id] : ''}
                              onChange={(e) =>
                                setGradeInput({
                                  ...gradeInput,
                                  [q.question_id]: e.target.value,
                                })
                              }
                              className="w-20 px-2 py-1 text-xs border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#4169C1] font-bold"
                            />
                            <span className="text-xs text-[#718096]">/ {q.marks}</span>
                          </div>

                          <div className="flex-1">
                            <input
                              type="text"
                              placeholder="Teacher feedback..."
                              value={feedbackInput[q.question_id] || ''}
                              onChange={(e) =>
                                setFeedbackInput({
                                  ...feedbackInput,
                                  [q.question_id]: e.target.value,
                                })
                              }
                              className="w-full px-3 py-1 text-xs border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#4169C1]"
                            />
                          </div>

                          <button
                            onClick={() => handleSaveEvaluation(q.question_id)}
                            disabled={savingGradeId === q.question_id}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#4169C1] hover:bg-[#233B67] transition-all flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingGradeId === q.question_id ? 'Saving...' : 'Update Grade'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E2E8F0] pt-4 flex justify-end">
              <button
                onClick={() => setSelectedAttemptId(null)}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-[#718096] hover:text-[#202B40] bg-[#EDF2FA] hover:bg-[#E2E8F0] transition-colors cursor-pointer"
              >
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Modal */}
      <Modal
        isOpen={feedbackModal.isOpen}
        onClose={() => setFeedbackModal({ ...feedbackModal, isOpen: false })}
        title={feedbackModal.title}
        message={feedbackModal.message}
        type={feedbackModal.type}
      />
    </div>
  );
};

export default TeacherExamResults;
