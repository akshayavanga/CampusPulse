import { Router } from 'express';
import { accessRouter } from './access.routes.ts';
import { alertsRouter } from './alerts.routes.ts';
import { announcementsRouter } from './announcements.routes.ts';
import { authRouter } from './auth.routes.ts';
import { communitiesRouter } from './communities.routes.ts';
import { dashboardsRouter } from './dashboards.routes.ts';
import { eventsRouter } from './events.routes.ts';
import { healthRouter } from './health.routes.ts';
import { noticesRouter } from './notices.routes.ts';
import { notificationsRouter } from './notifications.routes.ts';
import { teamsRouter } from './teams.routes.ts';
import { userRouter } from './user.routes.ts';

export const apiRouter = Router();

// Public liveness check; /health/db and /health/schema require admin role.
apiRouter.use('/', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/announcements', announcementsRouter);
apiRouter.use('/dashboards', dashboardsRouter);
apiRouter.use('/alerts', alertsRouter);
apiRouter.use('/notices', noticesRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/communities', communitiesRouter);
apiRouter.use('/events', eventsRouter);
apiRouter.use('/teams', teamsRouter);
apiRouter.use('/', accessRouter);
