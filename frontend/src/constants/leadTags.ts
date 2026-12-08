export interface LeadTagOption {
  value: string;
  label: string;
  autoQualifies: boolean;
  filterLabel: string;
}

export const LEAD_TAG_OPTIONS: LeadTagOption[] = [
  { value: 'Hot', label: 'Hot (Auto-creates Outreach Deal)', autoQualifies: true, filterLabel: 'Hot Leads' },
  { value: 'Warm', label: 'Warm (Auto-creates Outreach Deal)', autoQualifies: true, filterLabel: 'Warm Leads' },
  { value: 'Cold', label: 'Cold', autoQualifies: false, filterLabel: 'Cold Leads' },
  { value: 'High Priority', label: 'High Priority (Auto-creates Outreach Deal)', autoQualifies: true, filterLabel: 'High Priority' },
];

// Chip colours shared by the leads table and the lead modal.
export const LEAD_TAG_CHIP: Record<string, string> = {
  Hot: 'bg-destructive/15 text-destructive',
  'High Priority': 'bg-destructive/15 text-destructive',
  Warm: 'bg-primary/15 text-primary',
  Cold: 'bg-sky-500/15 text-sky-400',
};
