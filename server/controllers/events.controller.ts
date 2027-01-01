import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type {
  CreateEventInput,
  ListEventsQuery,
  MarkAttendanceInput,
  UpdateEventInput,
} from '../validators/events.validators.ts';
import {
  cancelEventRegistration,
  createEvent,
  exportEventRegistrationsCsv,
  listEventRegistrations,
  listEvents,
  markEventAttendance,
  registerForEvent,
  updateEvent,
} from '../services/events.service.ts';

function toSubject(req: AuthenticatedRequest) {
  return {
    id: req.auth!.user.id,
    role: req.auth!.user.role,
    department: req.auth!.user.department,
    graduationYear: req.auth!.user.graduationYear,
  };
}

function toAuditCtx(req: AuthenticatedRequest) {
  return {
    requestId: req.header('x-request-id') ?? null,
    ipAddress: req.ip ?? null,
  };
}

export const handleListEvents = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const query = ((res.locals['validated'] as { query?: ListEventsQuery } | undefined)?.query ??
      req.query) as ListEventsQuery;
    const data = await listEvents(toSubject(req), query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleCreateEvent = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const body = req.body as CreateEventInput;
    const event = await createEvent(toSubject(req), body, toAuditCtx(req));
    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
};

export const handleUpdateEvent = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as UpdateEventInput;
    const event = await updateEvent(toSubject(req), Number(id), body, toAuditCtx(req));
    res.status(200).json({ event });
  } catch (err) {
    next(err);
  }
};

export const handleRegisterForEvent = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const result = await registerForEvent(toSubject(req), Number(id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleCancelEventRegistration = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const result = await cancelEventRegistration(toSubject(req), Number(id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleListEventRegistrations = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const data = await listEventRegistrations(toSubject(req), Number(id));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleMarkEventAttendance = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id, userId } = req.params as unknown as { id: number; userId: number };
    const body = req.body as MarkAttendanceInput;
    const result = await markEventAttendance(
      toSubject(req),
      Number(id),
      Number(userId),
      body.status,
      toAuditCtx(req),
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleExportEventCsv = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const { filename, csv } = await exportEventRegistrationsCsv(toSubject(req), Number(id));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};
