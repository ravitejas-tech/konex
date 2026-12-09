import { supabase } from '../lib/supabase'
import type { OverviewPeriod, OverviewStats } from '../types'
import { RecordError } from './records'

export async function getOverviewStats(period: OverviewPeriod): Promise<OverviewStats> {
  const { data, error } = await supabase.rpc('overview_stats', { p_period: period })
  if (error) throw new RecordError(400, "Couldn't load the numbers. Try again.")
  return data as OverviewStats
}
