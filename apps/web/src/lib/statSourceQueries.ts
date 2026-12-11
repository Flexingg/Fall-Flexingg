/**
 * The "where did this come from" sheet's data. A server answers GET /api/me/day/stat; direct mode
 * builds the answer on the phone.
 */
import type { StatSourceResponse } from '@gauntlet/shared';
import { useQuery } from '@tanstack/react-query';
import { get } from './api';

export const statSourceKey = (date: string, metric: string) =>
  ['statSource', date, metric] as const;

export const useStatSource = (date: string, metric: string) =>
  useQuery({
    queryKey: statSourceKey(date, metric),
    queryFn: async (): Promise<StatSourceResponse> =>
      get<StatSourceResponse>(
        `/api/me/day/stat?date=${encodeURIComponent(date)}&metric=${encodeURIComponent(metric)}`,
      ),
    staleTime: 15_000,
  });
