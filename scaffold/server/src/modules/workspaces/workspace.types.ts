import type { Document, ObjectId } from 'mongodb';

export type WorkspaceRole = 'admin' | 'agent';

export interface WorkspacePigeonConfiguration {
  apiKey: string;
}

export interface WorkspaceDocument extends Document {
  _id: string;
  pigeon?: WorkspacePigeonConfiguration;
  createdAt: Date;
}

export interface WorkspaceMembershipDocument extends Document {
  _id: ObjectId;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface Workspace {
  id: string;
  pigeonConfigured: boolean;
  createdAt: Date;
}

export interface WorkspaceMembership {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}

export interface WorkspaceWithMembership {
  workspace: Workspace;
  membership: WorkspaceMembership;
}
