import { forgetOldNotes, releaseUnpaidBookings } from '@/modules/bookings/system';
import { removeForgottenFiles } from '@/modules/files/system';
import { forgetOldVisits } from '@/modules/identity/system';
import { remindCustomers, sendWaitingMails } from '@/modules/notifications/system';
import { forgetOldWishes } from '@/modules/quotations/system';
import { renewShowcase } from '@/modules/showcase/system';
import { forgetOldDetails } from '@/modules/travelers/system';

// WHAT RUNS BY THE CLOCK
// Every job can run at any time and as often as wanted, so a missed or a doubled call does no harm.

export const jobs = {
  'release unpaid bookings': releaseUnpaidBookings,
  'remind customers': remindCustomers,
  'renew the public pages': renewShowcase,
  'send waiting mails': sendWaitingMails,
  'forget old visits': forgetOldVisits,
  'forget old travelers': forgetOldDetails,
  'forget old notes': forgetOldNotes,
  'forget old wishes': forgetOldWishes,
  'remove forgotten files': removeForgottenFiles,
};

export type JobReport = Record<string, number | 'failed'>;

// Runs every job. One that fails does not stop the others.
export async function runJobs(work: Record<string, () => Promise<number>> = jobs): Promise<JobReport> {
  const report: JobReport = {};
  for (const [name, job] of Object.entries(work)) {
    try {
      report[name] = await job();
    } catch (error) {
      console.error(`The job to ${name} failed.`, error);
      report[name] = 'failed';
    }
  }
  return report;
}
