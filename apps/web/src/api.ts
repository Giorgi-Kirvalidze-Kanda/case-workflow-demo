import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Actor, CaseEvent, CaseSnapshot, LmsEvent } from '@demo/contracts';

const LMS_URL = 'http://localhost:4000';

export type LmsMode = 'online' | 'offline' | 'drops_responses';

export interface CaseDetails {
  case: CaseSnapshot;
  events: CaseEvent[];
  notifications: { key: string; to: Extract<Actor, 'doctor' | 'lab'>; message: string; sentAt: string }[];
  pending: { name: string; attempt: number; lastError?: string; nextAttemptAt?: number }[];
}

export interface LmsState {
  mode: LmsMode;
  orders: {
    orderId: string;
    caseId: string;
    status: 'queued' | LmsEvent['status'];
    requests: number;
  }[];
}

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(url: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
          },
          body: JSON.stringify(body),
        },
  );
  const content = await response.text();
  if (!response.ok) {
    let message = content;
    try {
      message = JSON.parse(content).error ?? content;
    } catch {}
    throw new RequestError(message, response.status);
  }
  return JSON.parse(content);
}

export const useCases = () =>
  useQuery({
    queryKey: ['cases'],
    queryFn: () => request<CaseSnapshot[]>('/api/cases'),
    refetchInterval: 1_500,
  });

export const useCase = (id: string) =>
  useQuery({
    queryKey: ['cases', id],
    queryFn: () => request<CaseDetails>(`/api/cases/${id}`),
    refetchInterval: 1_000,
    retry: false,
  });

export const useLms = () =>
  useQuery({
    queryKey: ['lms'],
    queryFn: () => request<LmsState>(`${LMS_URL}/simulator`),
    refetchInterval: 1_000,
  });

export function useSubmitCase(onSubmitted: (id: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Pick<CaseSnapshot, 'id' | 'patientRef' | 'clinic' | 'appliance' | 'records'>) =>
      request<{ id: string }>('/api/cases', input),
    onSuccess: ({ id }) => {
      onSubmitted(id);
      return queryClient.invalidateQueries({ queryKey: ['cases'] });
    },
  });
}

export function useCaseAction(id: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ action, body, key }: { action: string; body: object; key: string }) =>
      request<CaseSnapshot>(`/api/cases/${id}/${action}`, body, key),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['cases'] }),
  });
  return {
    run: (action: string, body: object = {}) => mutation.mutate({ action, body, key: crypto.randomUUID() }),
    busy: mutation.isPending,
    error: mutation.error,
  };
}

export function useLmsControl() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: object }) =>
      request(`${LMS_URL}/simulator/${path}`, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['lms'] }),
  });
}
