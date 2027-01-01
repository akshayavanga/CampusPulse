import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type {
  CreateCommunityInput,
  CreateCommunityPostInput,
  ListCommunitiesQuery,
  ReviewCommunityInput,
  UpdateCommunityInput,
} from '../validators/communities.validators.ts';
import {
  archiveCommunityPost,
  createCommunity,
  createCommunityPost,
  getCommunityById,
  joinCommunity,
  leaveCommunity,
  listCommunities,
  listCommunityMembers,
  listCommunityPosts,
  removeCommunityMember,
  reviewCommunity,
  updateCommunity,
  updateMemberRole,
} from '../services/communities.service.ts';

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

export const handleListCommunities = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const query = ((res.locals['validated'] as { query?: ListCommunitiesQuery } | undefined)?.query ??
      req.query) as ListCommunitiesQuery;
    const data = await listCommunities(toSubject(req), query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleGetCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const data = await getCommunityById(toSubject(req), Number(id));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleCreateCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const body = req.body as CreateCommunityInput;
    const community = await createCommunity(toSubject(req), body, toAuditCtx(req));
    res.status(201).json({ community });
  } catch (err) {
    next(err);
  }
};

export const handleUpdateCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as UpdateCommunityInput;
    const community = await updateCommunity(toSubject(req), Number(id), body, toAuditCtx(req));
    res.status(200).json({ community });
  } catch (err) {
    next(err);
  }
};

export const handleReviewCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as ReviewCommunityInput;
    const community = await reviewCommunity(toSubject(req), Number(id), body, toAuditCtx(req));
    res.status(200).json({ community });
  } catch (err) {
    next(err);
  }
};

export const handleJoinCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const result = await joinCommunity(toSubject(req), Number(id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleLeaveCommunity = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const result = await leaveCommunity(toSubject(req), Number(id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleListCommunityMembers = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const data = await listCommunityMembers(toSubject(req), Number(id));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleUpdateMemberRole = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id, userId } = req.params as unknown as { id: number; userId: number };
    const { role } = req.body as { role: 'member' | 'moderator' | 'lead' };
    const result = await updateMemberRole(
      toSubject(req),
      Number(id),
      Number(userId),
      role,
      toAuditCtx(req),
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleRemoveMember = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id, userId } = req.params as unknown as { id: number; userId: number };
    const result = await removeCommunityMember(
      toSubject(req),
      Number(id),
      Number(userId),
      toAuditCtx(req),
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleListCommunityPosts = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const data = await listCommunityPosts(toSubject(req), Number(id));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleCreateCommunityPost = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as CreateCommunityPostInput;
    const post = await createCommunityPost(toSubject(req), Number(id), body);
    res.status(201).json({ post });
  } catch (err) {
    next(err);
  }
};

export const handleArchiveCommunityPost = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id, postId } = req.params as unknown as { id: number; postId: number };
    const result = await archiveCommunityPost(toSubject(req), Number(id), Number(postId));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
