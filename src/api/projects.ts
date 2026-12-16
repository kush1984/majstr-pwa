import { api } from './client.ts';
import type {
  CalculatorObjectResponse,
  ObjectStage,
  ProjectRequest,
  ProjectResponse,
  ProjectStatus,
  SampleProjectRequest,
  Trade,
} from './types.ts';

/** Projects (construction sites) CRUD + status changes. */
export const projectsApi = {
  /** Filters on the derived {@link ObjectStage}, not the raw {@link ProjectStatus} column —
   *  object-status-unification. */
  list(stage?: ObjectStage): Promise<ProjectResponse[]> {
    return api
      .get<ProjectResponse[]>('/api/projects', {
        params: stage ? { stage } : undefined,
      })
      .then((r) => r.data);
  },

  get(id: string): Promise<ProjectResponse> {
    return api.get<ProjectResponse>(`/api/projects/${id}`).then((r) => r.data);
  },

  /** Spend a bought object credit on this view-only object (iteration-read-only-objects): it becomes a
   *  paid object for good. 409 OBJECT_NOT_LOCKED / NO_OBJECT_CREDIT. Online only. */
  unlock(id: string): Promise<ProjectResponse> {
    return api.post<ProjectResponse>(`/api/projects/${id}/unlock`).then((r) => r.data);
  },

  /** `id` (a client-generated UUID) rides the X-Entity-Uuid header → idempotent offline replay. */
  create(req: ProjectRequest, id?: string): Promise<ProjectResponse> {
    return api
      .post<ProjectResponse>('/api/projects', req, id ? { headers: { 'X-Entity-Uuid': id } } : undefined)
      .then((r) => r.data);
  },

  /**
   * A public calculator's result as his first object (iteration-public-pages): an estimate of his own catalog
   * positions at the page's quantities and the materials in the shopping list. The carry's id rides
   * X-Entity-Uuid, so a retried create lands on the same object. Takes a FREE slot like any object.
   */
  fromCalculator(calculator: string, inputs: Record<string, unknown>, id: string): Promise<CalculatorObjectResponse> {
    return api
      .post<CalculatorObjectResponse>('/api/projects/from-calculator', { calculator, inputs },
        { headers: { 'X-Entity-Uuid': id } })
      .then((r) => r.data);
  },

  /**
   * «Подивитися приклад» (V197): the server makes the training sample — an object with a priced
   * estimate for `trade` (absent = the master's first trade that has one). Outside the FREE cap;
   * 409 SAMPLE_PROJECT_EXISTS while one is alive. Online only: it is filled on the server.
   */
  createSample(trade?: Trade): Promise<ProjectResponse> {
    const body: SampleProjectRequest = trade ? { trade } : {};
    return api.post<ProjectResponse>('/api/projects/sample', body).then((r) => r.data);
  },

  update(id: string, req: ProjectRequest): Promise<ProjectResponse> {
    return api.put<ProjectResponse>(`/api/projects/${id}`, req).then((r) => r.data);
  },

  setStatus(id: string, status: ProjectStatus): Promise<ProjectResponse> {
    return api
      .patch<ProjectResponse>(`/api/projects/${id}/status`, { status })
      .then((r) => r.data);
  },

  remove(id: string): Promise<void> {
    return api.delete(`/api/projects/${id}`).then(() => undefined);
  },
};
