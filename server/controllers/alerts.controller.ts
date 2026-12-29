import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  acknowledgeAlert,
  createAlert,
  getActiveAlertBanner,
  getAlertById,
  getAlertCompliance,
  listAlerts,
  resolveAlert,
} from '../services/alerts.service.ts';
import type { PermissionSubject } from '../services/permissions.ts';
import type {
  AcknowledgeAlertInput,
  AlertComplianceQuery,
  CreateAlertInput,
  ListAlertsQuery,
  ResolveAlertInput,
} from '../validators/communication.validators.ts';

function toSubject(req: AuthenticatedRequest): PermissionSubject {
  const user = req.auth!.user;
  return {
    id: user.id,
    role: user.role,
    department: user.department,
    graduationYear: user.graduationYear,
  };
}

function getAuditContext(req: AuthenticatedRequest & { requestId?: string }) {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip ?? null,
  };
}

export async function handleListAlerts(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const query = validated.query as ListAlertsQuery;
    const result = await listAlerts(toSubject(req), query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleGetActiveAlerts(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await getActiveAlertBanner(toSubject(req));
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleGetAlertById(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const alert = await getAlertById(toSubject(req), id);
    res.status(200).json({ alert });
  } catch (error) {
    next(error);
  }
}

export async function handleCreateAlert(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const body = validated.body as CreateAlertInput;
    const result = await createAlert(toSubject(req), body, getAuditContext(req));
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleAcknowledgeAlert(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const body = validated.body as AcknowledgeAlertInput;
    const result = await acknowledgeAlert(toSubject(req), id, body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleResolveAlert(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const body = validated.body as ResolveAlertInput;
    const alert = await resolveAlert(toSubject(req), id, body, getAuditContext(req));
    res.status(200).json({ alert });
  } catch (error) {
    next(error);
  }
}

export async function handleGetAlertCompliance(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const query = validated.query as AlertComplianceQuery;
    const result = await getAlertCompliance(toSubject(req), id, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
