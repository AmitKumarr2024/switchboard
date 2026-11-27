import { ObjectId, type Db } from 'mongodb';
import { COLLECTIONS } from '../../shared/database/collections.js';
import type {
  Workspace,
  WorkspaceDocument,
  WorkspaceMembership,
  WorkspaceMembershipDocument,
  WorkspaceRole,
  WorkspaceWithMembership,
} from './workspace.types.js';

function toWorkspace(document: WorkspaceDocument): Workspace {
  return {
    id: document._id,
    pigeonConfigured: Boolean(document.pigeon?.apiKey),
    createdAt: document.createdAt,
  };
}

function toMembership(document: WorkspaceMembershipDocument): WorkspaceMembership {
  return {
    workspaceId: document.workspaceId,
    userId: document.userId,
    role: document.role,
  };
}

export class WorkspaceRepository {
  constructor(private readonly database: Db) {}

  async createWorkspace(
    workspaceId: string,
    pigeonApiKey?: string,
    createdAt = new Date(),
  ): Promise<Workspace> {
    const document: WorkspaceDocument = {
      _id: workspaceId,
      createdAt,
      ...(pigeonApiKey ? { pigeon: { apiKey: pigeonApiKey } } : {}),
    };
    await this.database.collection<WorkspaceDocument>(COLLECTIONS.workspaces).insertOne(document);
    return toWorkspace(document);
  }

  async findById(workspaceId: string): Promise<Workspace | null> {
    const document = await this.database
      .collection<WorkspaceDocument>(COLLECTIONS.workspaces)
      .findOne({ _id: workspaceId });
    return document ? toWorkspace(document) : null;
  }

  async addOrUpdateMember(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
    now = new Date(),
  ): Promise<WorkspaceMembership> {
    const workspaces = this.database.collection<WorkspaceDocument>(COLLECTIONS.workspaces);
    if (!(await workspaces.findOne({ _id: workspaceId }, { projection: { _id: 1 } }))) {
      throw new Error(`Workspace "${workspaceId}" does not exist.`);
    }

    const memberships = this.database.collection<WorkspaceMembershipDocument>(
      COLLECTIONS.workspaceMemberships,
    );
    await memberships.updateOne(
      { workspaceId, userId },
      {
        $set: { role, updatedAt: now },
        $setOnInsert: {
          _id: new ObjectId(),
          workspaceId,
          userId,
          createdAt: now,
        },
      },
      { upsert: true },
    );

    const membership = await memberships.findOne({ workspaceId, userId });
    if (!membership) throw new Error('Workspace membership was not persisted.');
    return toMembership(membership);
  }

  async findMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMembership | null> {
    const membership = await this.database
      .collection<WorkspaceMembershipDocument>(COLLECTIONS.workspaceMemberships)
      .findOne({ workspaceId, userId });
    return membership ? toMembership(membership) : null;
  }

  async findForUser(userId: string): Promise<WorkspaceWithMembership[]> {
    const memberships = await this.database
      .collection<WorkspaceMembershipDocument>(COLLECTIONS.workspaceMemberships)
      .find({ userId })
      .sort({ workspaceId: 1 })
      .toArray();
    if (memberships.length === 0) return [];

    const workspaceIds = memberships.map(({ workspaceId }) => workspaceId);
    const workspaces = await this.database
      .collection<WorkspaceDocument>(COLLECTIONS.workspaces)
      .find({ _id: { $in: workspaceIds } })
      .toArray();
    const workspaceById = new Map(workspaces.map((workspace) => [workspace._id, workspace]));

    return memberships.flatMap((membership) => {
      const workspace = workspaceById.get(membership.workspaceId);
      return workspace
        ? [{ workspace: toWorkspace(workspace), membership: toMembership(membership) }]
        : [];
    });
  }

  async setPigeonApiKey(workspaceId: string, apiKey: string): Promise<boolean> {
    const result = await this.database
      .collection<WorkspaceDocument>(COLLECTIONS.workspaces)
      .updateOne({ _id: workspaceId }, { $set: { 'pigeon.apiKey': apiKey } });
    return result.matchedCount === 1;
  }

  async getPigeonApiKey(workspaceId: string): Promise<string | null> {
    const workspace = await this.database
      .collection<WorkspaceDocument>(COLLECTIONS.workspaces)
      .findOne(
        { _id: workspaceId },
        { projection: { 'pigeon.apiKey': 1 } },
      );
    return workspace?.pigeon?.apiKey ?? null;
  }
}
