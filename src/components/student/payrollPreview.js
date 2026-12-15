import { getStudentAssignments, isStudentJobEnded, summarizePayroll } from "../../utils/studentWorkers";

export function payrollPreview(jobs) {
  const rows = getStudentAssignments({ jobs }).map((job) => ({
    ...job,
    ended: isStudentJobEnded(job),
  }));
  const current = rows.filter((row) => !row.ended);
  const { totalHours, totalPay, unpricedCount } = summarizePayroll(current);
  return {
    rows,
    totalHours,
    weekly: totalPay == null ? "—" : "$" + totalPay.toFixed(2),
    monthly: totalPay == null ? "—" : "$" + ((totalPay * 52) / 12).toFixed(2),
    incomplete: unpricedCount > 0,
    jobCount: current.length,
    endedCount: rows.length - current.length,
  };
}
