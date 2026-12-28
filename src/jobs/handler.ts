import { runJobs, type JobReport } from './index';

// The entry for a timer in the cloud. An error tells the timer to try again, which is safe with these jobs.
export async function handler(): Promise<JobReport> {
  const report = await runJobs();
  console.log(JSON.stringify(report));
  if (Object.values(report).includes('failed')) throw new Error('At least one job failed. The log says which one.');
  return report;
}
