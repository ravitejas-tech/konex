import { useQuery } from '@tanstack/react-query'
import api from '../api/client'
import proposalApi from '../api/proposals'

/** Query key of the suggested number — invalidate after any proposal is created/added. */
export const NEXT_PROPOSAL_NUMBER_KEY = ['proposal-next-number']

/** Number suggested for a new proposal (`PROP/029`): highest in use + 1, editable by the user. */
export const useNextProposalNumber = (native = false) =>
  useQuery<string>({
    queryKey: native ? [...NEXT_PROPOSAL_NUMBER_KEY, 'native'] : NEXT_PROPOSAL_NUMBER_KEY,
    queryFn: () => (native ? proposalApi : api).get('/proposals/next-number').then((r) => r.data.proposal_number),
    staleTime: 0,
  })
