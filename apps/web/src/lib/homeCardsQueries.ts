/**
 * Dismissed / pinned Today cards (see shared/homeCards.ts). Changes show at once and are sent to
 * the server as small operations; if sending fails the card list is re-read so the screen never
 * lies for long.
 */
import {
  applyHomeCardsOp,
  EMPTY_HOME_CARDS,
  type HomeCards,
  type HomeCardsOp,
} from '@gauntlet/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from './api';

export const homeCardsKey = ['home-cards'] as const;

export function useHomeCards(enabled = true) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: homeCardsKey,
    enabled,
    queryFn: () => get<HomeCards>('/api/me/home-cards'),
    staleTime: 60_000,
  });
  const change = useMutation({
    mutationFn: (op: HomeCardsOp) => post<HomeCards>('/api/me/home-cards', op),
    onMutate: async (op) => {
      await qc.cancelQueries({ queryKey: homeCardsKey });
      qc.setQueryData<HomeCards>(homeCardsKey, (old) =>
        applyHomeCardsOp(old ?? EMPTY_HOME_CARDS, op),
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: homeCardsKey }),
  });
  return {
    /** null until the first answer, so a dismissed card never flashes up. */
    state: q.data ?? (q.isError ? EMPTY_HOME_CARDS : null),
    change: (op: HomeCardsOp) => change.mutate(op),
  };
}
