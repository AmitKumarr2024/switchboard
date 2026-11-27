import type { RequestHandler } from 'express';
import { getAuthServices } from '../services/auth-services.js';

export const requireWorkspaceMember: RequestHandler = async (request, response, next) => {
  const session = request.authSession;
  if (!session) {
    response.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const workspaceId = request.query.workspace;
  if (typeof workspaceId !== 'string' || workspaceId.length === 0) {
    response.status(400).json({ error: 'A workspace is required.' });
    return;
  }

  try {
    const { workspaces } = await getAuthServices();
    const membership = await workspaces.findMembership(workspaceId, session.sub);
    if (!membership) {
      response.status(403).json({ error: 'Workspace access denied.' });
      return;
    }
    request.workspaceMembership = membership;
    next();
  } catch (error) {
    next(error);
  }
};
