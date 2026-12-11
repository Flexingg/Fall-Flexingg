import type {
  ProfileResponse,
  ChallengeDetail,
  ChallengeEventsResponse,
  ChallengeProgress,
  ChallengeResult,
  ChallengeSummary,
  FeedEvent,
  FriendsResponse,
  SourcesResponse,
  TodayResponse,
  TrendsOverview,
  TrendsResponse,
  WallpaperResponse,
} from '@gauntlet/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, get } from './api';
import { usePendingUndo } from './undo';

export const keys = {
  today: ['today'] as const,
  feed: ['feed'] as const,
  challenges: ['challenges'] as const,
  challenge: (id: string) => ['challenge', id] as const,
  progress: (id: string) => ['progress', id] as const,
  result: (id: string) => ['result', id] as const,
  friends: ['friends'] as const,
  trends: (range: string, metric: string) => ['trends', range, metric] as const,
  sources: ['sources'] as const,
  history: ['history-import'] as const,
  profiles: ['profile'] as const,
  sourcePriority: ['source-priority'] as const,
  profile: (id: string) => ['profile', id] as const,
  wallpaper: ['wallpaper'] as const,
};

/** Numbers that move while you watch (today, a live challenge): look again every minute. */
const live = { refetchInterval: 60_000, refetchOnWindowFocus: true };
/** Lists that change slowly (feed, challenge list, friends): every few minutes and on coming back. */
const calm = { refetchInterval: 180_000, refetchOnWindowFocus: true };

export const useToday = (enabled = true) =>
  useQuery({
    queryKey: keys.today,
    queryFn: () => get<TodayResponse>('/api/me/today'),
    enabled,
    ...live,
  });
/** Today's food, water and lifting against goals: what the live wallpaper draws. */
export const useWallpaper = (enabled = true) =>
  useQuery({
    queryKey: keys.wallpaper,
    queryFn: () => get<WallpaperResponse>('/api/me/wallpaper'),
    enabled,
    ...calm,
  });
export const useFeed = () =>
  useQuery({
    queryKey: keys.feed,
    queryFn: () => get<FeedEvent[]>('/api/feed?limit=20'),
    enabled: true,
    ...calm,
  });
export const useChallenges = (enabled = true) => {
  // A challenge you just left (still undoable) is already gone from the list.
  const waiting = usePendingUndo();
  return useQuery({
    queryKey: keys.challenges,
    queryFn: () => get<ChallengeSummary[]>('/api/challenges'),
    enabled,
    select: useCallback(
      (list: ChallengeSummary[]) => list.filter((c) => !waiting.has(`leave:${c.id}`)),
      [waiting],
    ),
    ...calm,
  });
};
export const useChallenge = (id: string) =>
  useQuery({
    queryKey: keys.challenge(id),
    queryFn: () => get<ChallengeDetail>(`/api/challenges/${id}`),
    ...live,
  });
export const useProgress = (id: string) =>
  useQuery({
    queryKey: keys.progress(id),
    queryFn: () => get<ChallengeProgress>(`/api/challenges/${id}/progress`),
    enabled: true,
    ...live,
  });
/** What counted on one day (Show Events). */
export const useEvents = (id: string, date: string, userId: string | null, enabled: boolean) =>
  useQuery({
    queryKey: ['events', id, date, userId] as const,
    queryFn: () =>
      get<ChallengeEventsResponse>(
        `/api/challenges/${id}/events?date=${date}${userId ? `&userId=${userId}` : ''}`,
      ),
    enabled: enabled,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
export const useResult = (id: string) =>
  useQuery({
    queryKey: keys.result(id),
    queryFn: () => get<ChallengeResult>(`/api/challenges/${id}/result`),
  });
export const useFriends = () => {
  // Someone you just unfriended (still undoable) is already gone from the crew.
  const waiting = usePendingUndo();
  return useQuery({
    queryKey: keys.friends,
    queryFn: () => get<FriendsResponse>('/api/friends'),
    select: useCallback(
      (d: FriendsResponse) => ({
        ...d,
        friends: d.friends.filter((f) => !waiting.has(`unfriend:${f.id}`)),
      }),
      [waiting],
    ),
    ...calm,
  });
};
export const useTrendsOverview = (range: 'day' | 'week' | 'month') =>
  useQuery({
    queryKey: ['trends-overview', range] as const,
    queryFn: () => get<TrendsOverview>(`/api/me/trends/overview?range=${range}`),
  });
export const useTrends = (range: 'day' | 'week' | 'month', metric: string) =>
  useQuery({
    queryKey: keys.trends(range, metric),
    queryFn: () =>
      get<TrendsResponse>(`/api/me/trends?range=${range}&metric=${encodeURIComponent(metric)}`),
  });
export const useSources = () =>
  useQuery({
    queryKey: keys.sources,
    queryFn: () => get<SourcesResponse>('/api/sources'),
  });
/** Someone's profile, or your own (needs an account). */
export const useProfile = (id: string) =>
  useQuery({
    queryKey: keys.profile(id),
    enabled: !!id,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
    queryFn: () => get<ProfileResponse>(`/api/users/${encodeURIComponent(id)}/profile`),
  });
