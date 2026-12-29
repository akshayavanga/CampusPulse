import { Router } from 'express';
import { accessRouter } from './access.routes.ts';
import { alertsRouter } from './alerts.routes.ts';
import { announcementsRouter } from './announcements.routes.ts';
import { authRouter } from './auth.routes.ts';
import { dashboardsRouter } from './dashboards.routes.ts';
import { healthRouter } from './health.routes.ts';
import { noticesRouter } from './notices.routes.ts';
import { notificationsRouter } from './notifications.routes.ts';
import { userRouter } from './user.routes.ts';

export const apiRouter = Router();

// Existing health-check routes remain untouched and public.
apiRouter.use('/', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/announcements', announcementsRouter);
apiRouter.use('/dashboards', dashboardsRouter);
apiRouter.use('/alerts', alertsRouter);
apiRouter.use('/notices', noticesRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/', accessRouter);
