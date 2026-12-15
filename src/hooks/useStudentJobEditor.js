import { useState } from "react";
import { createStudentJobDraft, getStudentJobError } from "../utils/studentJobDrafts";
import { parseStudentWorkerDate } from "../utils/studentWorkers";
import { toLocalISODate } from "../utils/timeUtils";

// The containing form owns the draft, including while its JobCard is unmounted
// by a tab change. JobCard never copies a new prop object over entered values.
export default function useStudentJobEditor(jobs, setJobs, employment) {
  const [editor, setEditor] = useState(null);
  const [jobError, setJobError] = useState("");

  // Payroll, the employment timeline and Save must preview the same jobs,
  // including an unfinished edit when its JobCard is on another tab.
  const draftJobs = editor ? [...jobs] : jobs;
  if (editor) {
    if (editor.index === "new") draftJobs.push(editor.draft);
    else draftJobs[editor.index] = editor.draft;
  }

  const collectJobs = () => {
    if (!editor) return jobs;
    const error = getStudentJobError(editor.draft);
    setJobError(error);
    if (error) return null;
    return draftJobs;
  };

  const commitJob = () => {
    const next = collectJobs();
    if (!next) return null;
    setJobs(next);
    setEditor(null);
    setJobError("");
    return next;
  };

  const startNewJob = () => {
    if (!commitJob()) return;
    // A job added later (e.g. a new semester) starts today, not on the
    // student's original hire date; a future hire date is kept.
    const hireDate = parseStudentWorkerDate(employment.startDate);
    setEditor({
      index: "new",
      draft: createStudentJobDraft({
        id: crypto.randomUUID(),
        startDate: hireDate && hireDate > new Date() ? employment.startDate : toLocalISODate(),
        endDate: employment.endDate || "",
      }),
    });
  };

  const startEditingJob = (index) => {
    const next = commitJob();
    if (!next) return;
    setEditor({ index, draft: createStudentJobDraft(next[index]) });
  };

  const changeDraft = (draft) => {
    setEditor((current) => current ? { ...current, draft } : current);
    setJobError("");
  };

  const cancelJob = () => {
    setEditor(null);
    setJobError("");
  };

  const removeJob = (index) => {
    const next = editor?.index === index ? jobs : collectJobs();
    if (!next) return;
    setJobs(next.filter((_, jobIndex) => jobIndex !== index));
    cancelJob();
  };

  return { editor, draftJobs, jobError, collectJobs, commitJob, startNewJob, startEditingJob, changeDraft, cancelJob, removeJob };
}
