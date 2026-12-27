export const ROLES = ['administrator', 'manager', 'travel_staff', 'accounting', 'tour_guide', 'customer'] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ROLES.filter((role) => role !== 'customer');

export const roleNames: Record<Role, string> = {
  administrator: 'Administrator',
  manager: 'Manager',
  travel_staff: 'Travel staff',
  accounting: 'Accounting',
  tour_guide: 'Tour guide',
  customer: 'Customer',
};
