import React, { useEffect, useState } from 'react';
import { GraduationCap, Mail, MapPin, ShieldCheck, FileText, X } from 'lucide-react';

export const TEAM_MEMBERS = [
  {
    id: 'tm1',
    name: 'Mrs.C.ANNAPOORANI',
    email: 'cvpoorani@gmail.com',
  },
  {
    id: 'tm2',
    name: 'Mr. S.VIGNESH',
    email: 'vicky366vj@gmail.com',
  },
  {
    id: 'tm3',
    name: 'Mr.TARUNKUMAR V',
    email: 'taruntk2008@gmail.com',
  },
  {
    id: 'tm4',
    name: 'Mr.YOGGESH N',
    email: 'yoggeshnr@gmail.com',
  },
  {
    id: 'tm5',
    name: 'Mr.TAMILSELVAN D',
    email: 'tamil3634786@gmail.com',
  },
  {
    id: 'tm6',
    name: 'Mr. RAGAVENDRAN H',
    email: 'ragavendranragul600@gmail.com',
  },
];

const MENTOR_MEMBERS = TEAM_MEMBERS.slice(0, 2);
const DEVELOPER_MEMBERS = TEAM_MEMBERS.slice(2);

interface GlobalFooterProps {
  className?: string;
}

export const GlobalFooter: React.FC<GlobalFooterProps> = ({ className = '' }) => {
  const [policyModal, setPolicyModal] = useState<'privacy' | 'terms' | null>(null);

  useEffect(() => {
    if (!policyModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPolicyModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [policyModal]);

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <footer
      id="welcome-about-section"
      className={`relative z-10 border-t border-[#E4E1DA] dark:border-slate-800/80 bg-[#F3F1EC] dark:bg-[#080D1A] pt-12 pb-8 px-4 sm:px-8 lg:px-10 ${className}`}
    >
      <div className="max-w-[1480px] mx-auto space-y-10">
        {/* ROW 1: Brand & Overview | Credits */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-violet-100 dark:bg-sky-500/15 border border-violet-200 dark:border-sky-400/30 flex items-center justify-center text-violet-700 dark:text-sky-400 shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Exam
                <span className="bg-gradient-to-r from-violet-600 to-cyan-600 dark:from-purple-400 dark:to-cyan-400 bg-clip-text text-transparent">
                  Flow
                </span>
              </span>
            </div>

            <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
              ExamFlow is a unified digital examination and automated programming
              evaluation platform engineered for academic integrity. Featuring a
              3-strike fullscreen proctoring lockdown, multi-language code
              sandbox (C, C++, Java, Python, JavaScript, SQL), randomized
              per-candidate papers, and bulk Section A–L merit certificate
              generation, ExamFlow streamlines assessment for faculty and students.
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center space-y-2.5 lg:pt-2 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
            <div>
              <strong className="text-slate-900 dark:text-slate-100 font-bold">
                Created &amp; Designed By:
              </strong>{' '}
              TarunKumar V &amp; Team
            </div>
            <div>
              <strong className="text-slate-900 dark:text-slate-100 font-bold">
                Developed By:
              </strong>{' '}
              5-Member Student Development Team — Department of AI &amp; Data
              Science, Panimalar Engineering College (2025–2026)
            </div>
          </div>
        </div>

        {/* ROW 2: Contact & Mentors | Developers */}
        <div
          id="welcome-contact-section"
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pt-6 border-t border-[#E4E1DA] dark:border-slate-800/70"
        >
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Contact Us
              </h3>
              <div className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300">
                <MapPin className="w-4 h-4 text-violet-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  Department of AI &amp; Data Science, Panimalar Engineering
                  College, Chennai
                </span>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Mentored By
              </div>

              <div className="space-y-3">
                {MENTOR_MEMBERS.map((member) => (
                  <div key={member.id} className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {member.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <a
                        href={`mailto:${member.email}`}
                        className="inline-flex items-center gap-1.5 hover:text-violet-700 dark:hover:text-sky-300 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5 text-violet-600/80 dark:text-sky-400/80 shrink-0" />
                        <span>{member.email}</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3 lg:pl-12">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Developed By
            </div>

            <div className="space-y-3">
              {DEVELOPER_MEMBERS.map((member) => (
                <div key={member.id} className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {member.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <a
                      href={`mailto:${member.email}`}
                      className="inline-flex items-center gap-1.5 hover:text-violet-700 dark:hover:text-sky-300 transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 text-violet-600/80 dark:text-sky-400/80 shrink-0" />
                      <span>{member.email}</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ROW 3: Bottom Bar */}
        <div className="border-t border-[#E4E1DA] dark:border-slate-800/70 pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div>© 2026 ExamFlow · Department of AI &amp; Data Science, Panimalar Engineering College.</div>
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => setPolicyModal('privacy')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setPolicyModal('terms')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('welcome-contact-section')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Department Contact
            </button>
          </div>
        </div>
      </div>

      {/* Inline Institutional Policy / Terms Modal */}
      {policyModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={policyModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
          onClick={() => setPolicyModal(null)}
          className="fixed inset-0 z-[120] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/30 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {policyModal === 'privacy' ? (
                  <ShieldCheck className="w-5 h-5 text-violet-600 dark:text-purple-400" />
                ) : (
                  <FileText className="w-5 h-5 text-violet-600 dark:text-purple-400" />
                )}
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {policyModal === 'privacy'
                    ? 'ExamFlow Institutional Privacy & Proctoring Policy'
                    : 'ExamFlow Academic Terms of Service'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setPolicyModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-h-[65vh] overflow-y-auto">
              {policyModal === 'privacy' ? (
                <>
                  <p>
                    ExamFlow collects only institutional academic records required to administer examinations, verify candidate identity, evaluate responses, and issue verified certificates for the Department of AI &amp; Data Science, Panimalar Engineering College.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-white">Authentication &amp; Data Isolation:</strong> Passwords are stored exclusively as salted scrypt hashes. Session cookies are HttpOnly and role-scoped so students only access their own attempts and results, while subject faculty view only their assigned subjects and sections.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-white">Proctoring Signals:</strong> Fullscreen exits, tab switches, and optional webcam monitor status are logged solely for academic integrity review by authorized department administrators.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Access to ExamFlow is restricted to authorized students, subject faculty, and examination administrators of Panimalar Engineering College. Sharing credentials or attempting to bypass examination lockdown controls is strictly prohibited.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-white">Assessment Integrity:</strong> Active examinations enforce fullscreen focus, clipboard restrictions, and a 3-strike violation limit. Exceeding the maximum violation threshold automatically submits and locks the attempt pending Super Admin review.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-white">Retakes &amp; Evaluation:</strong> All programming submissions are graded against server-side test suites, and any examination retake requires explicit Administrator approval.
                  </p>
                </>
              )}
            </div>
            <div className="px-5 py-3 border-t border-[#E4E1DA] dark:border-purple-500/20 flex justify-end">
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
};
