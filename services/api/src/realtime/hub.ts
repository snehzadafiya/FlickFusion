import type { Server } from 'socket.io';

let socketServer: Server | null = null;

export function setSocketServer(io: Server | null): void {
  socketServer = io;
}

export function getSocketServer(): Server | null {
  return socketServer;
}

export function emitToRoom(roomId: string, event: string, payload: unknown): void {
  socketServer?.to(`room:${roomId}`).emit(event, payload);
}

export function emitToConversation(conversationId: string, event: string, payload: unknown): void {
  socketServer?.to(`conversation:${conversationId}`).emit(event, payload);
}

export function emitToConversationAndMembers(
  conversationId: string,
  memberUserIds: string[],
  event: string,
  payload: unknown,
): void {
  if (!socketServer) return;
  const targets = [
    `conversation:${conversationId}`,
    ...Array.from(new Set(memberUserIds)).map((id) => `user:${id}`),
  ];
  socketServer.to(targets).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  socketServer?.to(`user:${userId}`).emit(event, payload);
}
