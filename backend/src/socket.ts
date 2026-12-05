import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import { verifyToken } from './lib/jwt';
import { env } from './config/env';

export interface SocketEvents {
  'flag:changed': { projectId: string; flagKey: string; environment: string };
  'deployment:changed': { projectId: string; flagId: string; deploymentId: string };
  'audit:new': { projectId: string; action: string };
}

let io: Server | null = null;

export function initSocket(server: HttpServer) {
  io = new Server(server, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
    path: '/socket.io',
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('unauthorized'));
    try {
      const payload = verifyToken(token);
      (socket.data as any).user = payload;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket.data as any).user;
    socket.join(`org:${user.orgId}`);
    socket.on('project:join', (projectId: string) => socket.join(`project:${projectId}`));
    socket.on('project:leave', (projectId: string) => socket.leave(`project:${projectId}`));
  });

  return io;
}

export function emitFlagChanged(projectId: string, flagKey: string, environment: string) {
  io?.to(`project:${projectId}`).emit('flag:changed', { projectId, flagKey, environment });
}

export function emitDeploymentChanged(projectId: string, flagId: string, deploymentId: string) {
  io?.to(`project:${projectId}`).emit('deployment:changed', { projectId, flagId, deploymentId });
}

export function emitAuditNew(projectId: string, action: string) {
  io?.to(`project:${projectId}`).emit('audit:new', { projectId, action });
}
